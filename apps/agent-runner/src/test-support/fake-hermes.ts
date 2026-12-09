import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { script } from "./fixtures";

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
const emit = (record: object) => `emit ${quote(JSON.stringify(record))}`;

const say = (text: string) => emit({ type: "text", text });
const tool = (name: string, input: Record<string, unknown>) =>
  emit({ type: "tool_use", name, input });
const finish = (text: string, exitCode = 0) =>
  `finish ${exitCode} ${quote(JSON.stringify(text))}`;

/**
 * Shell lines of a fake Hermes turn. Each runs in the attached call, where
 * $dir is the checkout, $root the test's directory and $n the call's number.
 */
export const turn = {
  say,
  tool,
  /** Ends the turn with its result, which settles it, and exits. */
  finish,
  /** Says the answer, then ends the turn with it, as Hermes does. */
  answer: (text: string) => [say(text), finish(text)].join("\n"),
  /** Writes a file in the checkout and commits it. */
  commit: (file: string, message: string) =>
    `(cd "$dir" && echo ${quote(message)} > ${quote(file)} && git add -A && git commit -q -m ${quote(message)})`,
  /**
   * A tool that runs until the runner stops the gateway; the turn then ends
   * as Hermes ends it, as soon as the gateway got the signal: an
   * interrupted tool result and exit code 130. <root>/waiting-<n> marks that
   * the tool runs.
   */
  interruptedIn: (name: string, input: Record<string, unknown>) =>
    [tool(name, input), "await_stop", `interrupted ${quote(name)}`].join("\n"),
  /**
   * The same tool, but the client exits without a result once its gateway
   * is stopped, so the turn never settles and the session is paused.
   */
  lostIn: (name: string, input: Record<string, unknown>) =>
    [tool(name, input), "await_stop", "exit 1"].join("\n"),
  /** Every later call in this Hermes home fails to start its gateway. */
  breakStore: 'touch "$store/corrupt"',
};

// Runs until SIGTERM, as Hermes's gateway does, for two minutes at most. On
// the signal it marks <root>/stopping-<pid> at once, as the real one settles
// the turn, then takes stopSeconds to exit.
const GATEWAY = (root: string, stopSeconds: number) => `root=${quote(root)}
trap 'touch "$root/stopping-$$"; kill $! 2>/dev/null; sleep ${stopSeconds}; exit 0' TERM
i=0
while [ "$i" -lt 120 ]; do
  sleep 1 &
  wait $!
  i=$((i + 1))
done`;

const HERMES = (root: string) => `root=${quote(root)}
store="$HERMES_HOME/fake-sessions"
mkdir -p "$store"

if [ "$1" = sessions ]; then
  echo "discard=$3 home=$HERMES_HOME" >> "$root/hermes.log"
  rm -f "$store/$3/running"
  exit 0
fi

n=$(( $(cat "$root/hermes-calls" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$root/hermes-calls"
cat > "$root/prompt-$n.txt"

shift
resume=""; dir=""; yolo=no; toolsets=""; flags=""; session=""; gw=""
while [ $# -gt 0 ]; do
  case "$1" in
    --resume) resume="$2"; shift ;;
    --query-file|--format) shift ;;
    --yolo) yolo=yes; flags="$flags $1" ;;
    *)
      [ "$1" = --in ] && dir="$2"
      [ "$1" = -t ] && toolsets="$2"
      flags="$flags $1 $2"; shift ;;
  esac
  shift
done
form=new
[ -n "$resume" ] && form=minimal
[ -n "$resume" ] && [ -n "$flags" ] && form=full

note() {
  echo "call=$n form=$form session=\${session:--} home=$HERMES_HOME gateway=\${gw:--} stopping=$stopping yolo=$yolo toolsets=$toolsets write_root=$HERMES_WRITE_SAFE_ROOT $*" >> "$root/hermes.log"
}
emit() { printf '%s\\n' "$1"; }
finish() {
  extra=""
  [ -n "$3" ] && extra=",\\"error\\":$3"
  printf '{"type":"result","exit_code":%s,"text":%s,"session_id":"%s"%s}\\n' "$1" "$2" "$session" "$extra"
  rm -f "$store/$session/running"
  exit "$1"
}
# Attaching failed, so the result names no session.
refuse() {
  note "refused=$1"
  echo "$2" >&2
  printf '{"type":"result","exit_code":%s,"text":"","error":"%s","session_id":""}\\n' "$1" "$2"
  exit "$1"
}
alive() { grep -qs '^State:[[:space:]]*[^Z[:space:]]' "/proc/$1/status"; }
# Until the gateway was told to stop, as a client attached to it waits.
await_stop() {
  touch "$root/waiting-$n"
  i=0
  while alive "$gw" && [ ! -e "$root/stopping-$gw" ]; do
    i=$((i + 1))
    [ "$i" -gt 150 ] && finish 1 '""' '"fake hermes: nobody stopped the gateway"'
    sleep 0.1
  done
}
interrupted() {
  emit "{\\"type\\":\\"tool_result\\",\\"name\\":\\"$1\\",\\"output\\":\\"[Command interrupted]\\",\\"is_error\\":true}"
  finish 130 '""'
}

[ -e "$store/corrupt" ] && refuse 1 "Gateway could not start: CorruptStoreError"
gw=$(cat "$HERMES_HOME/gateway.pid" 2>/dev/null)
if [ -z "$gw" ] || ! alive "$gw"; then
  setsid sh "$root/fake-gateway" gateway run < /dev/null > /dev/null 2>&1 &
  gw=$!
  echo "$gw" > "$HERMES_HOME/gateway.pid"
  echo "$gw" >> "$root/gateways.log"
fi
# A gateway on its way out still takes the call.
stopping=no
[ -e "$root/stopping-$gw" ] && stopping=yes

if [ -n "$resume" ]; then
  session="$resume"
  [ -d "$store/$session" ] || refuse 1 "No session found matching $resume"
  [ -n "$flags" ] && [ "$flags" != "$(cat "$store/$session/flags")" ] && refuse 2 "Resume retains gateway session policy"
  if [ -e "$store/$session/running" ]; then
    note "refused=3"
    printf '{"type":"result","exit_code":3,"text":"","error":"Session %s is paused","session_id":"%s"}\\n' "$session" "$session"
    exit 3
  fi
else
  session="sess-$n"
  mkdir -p "$store/$session"
  echo "$flags" > "$store/$session/flags"
fi
touch "$store/$session/running"
note
echo "Session: $session" >&2
emit '{"type":"system","subtype":"init"}'
[ -e "$root/turn-$n.sh" ] && . "$root/turn-$n.sh"
finish 1 '""' '"fake hermes: the turn ended without a result"'`;

export type FakeHermesCall = {
  call: number;
  // new, or a resume in the full or minimal form.
  form: "new" | "full" | "minimal";
  session: string;
  home: string;
  gateway: string;
  // It attached to a gateway that was told to stop and hadn't exited yet.
  stoppingGateway: boolean;
  yolo: string;
  toolsets: string;
  writeRoot: string;
  // The exit code of a call that couldn't attach to its session.
  refused: string | null;
};

const parseLine = (line: string) =>
  Object.fromEntries(
    line
      .split(" ")
      .filter(Boolean)
      .map((pair) => {
        const at = pair.indexOf("=");
        return [pair.slice(0, at), pair.slice(at + 1)];
      }),
  ) as Record<string, string | undefined>;

const isAlive = async (pid: string) =>
  /^State:\s+[^Z\s]/m.test(
    await readFile(`/proc/${pid}/status`, "utf8").catch(() => ""),
  );

/**
 * A fake `hermes` that works like Hermes's sessions: each Hermes home gets a
 * gateway, a process of its own session whose command line holds `gateway
 * run` and whose pid is in <home>/gateway.pid; sessions live in the home and
 * resume with `chat --resume <id>`, with identical flags or none (other
 * flags exit 2); a turn that never settled leaves its session paused (exit
 * 3) until `sessions discard <id> --yes`; a broken store fails every call
 * (exit 1, no session). Call n runs the lines of turns[n] once attached, and
 * calls are logged to <root>/hermes.log and their prompts kept. A gateway
 * exits gatewayStopSeconds after its SIGTERM, and takes calls meanwhile.
 */
export async function fakeHermes(
  root: string,
  turns: Record<number, string[]>,
  options: { gatewayStopSeconds?: number } = {},
) {
  await script(
    root,
    "fake-gateway",
    GATEWAY(root, options.gatewayStopSeconds ?? 0),
  );
  for (const [call, lines] of Object.entries(turns))
    await writeFile(
      path.join(root, `turn-${call}.sh`),
      `${lines.join("\n")}\n`,
    );
  const log = async () =>
    existsSync(path.join(root, "hermes.log"))
      ? (await readFile(path.join(root, "hermes.log"), "utf8"))
          .split("\n")
          .filter(Boolean)
          .map(parseLine)
      : [];
  return {
    bin: await script(root, "hermes", HERMES(root)),
    async calls(): Promise<FakeHermesCall[]> {
      return (await log())
        .filter((line) => line.call)
        .map((line) => ({
          call: Number(line.call),
          form: line.form as FakeHermesCall["form"],
          session: line.session ?? "-",
          home: line.home ?? "",
          gateway: line.gateway ?? "-",
          stoppingGateway: line.stopping === "yes",
          yolo: line.yolo ?? "",
          toolsets: line.toolsets ?? "",
          writeRoot: line.write_root ?? "",
          refused: line.refused ?? null,
        }));
    },
    /** The sessions discarded, in order. */
    async discarded(): Promise<string[]> {
      return (await log()).flatMap((line) => line.discard ?? []);
    },
    prompt: (call: number) =>
      readFile(path.join(root, `prompt-${call}.txt`), "utf8"),
    /** Resolves once call n runs a tool that waits for the gateway's stop. */
    async waiting(call: number) {
      const file = path.join(root, `waiting-${call}`);
      for (let waited = 0; !existsSync(file); waited += 50) {
        if (waited > 10_000)
          throw new Error(`Hermes call ${call} never waited`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
    /** The gateways it started that still run. */
    async liveGateways(): Promise<string[]> {
      const file = path.join(root, "gateways.log");
      if (!existsSync(file)) return [];
      const pids = (await readFile(file, "utf8")).split("\n").filter(Boolean);
      const alive = await Promise.all(pids.map(isAlive));
      return pids.filter((_, index) => alive[index]);
    },
  };
}

export type FakeHermes = Awaited<ReturnType<typeof fakeHermes>>;
