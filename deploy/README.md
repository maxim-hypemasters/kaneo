# HypeHub servers

| Server | Address | What it runs |
| --- | --- | --- |
| Development | `hub-dev.hypemasters.com` | Every merge to `main`, once CI has passed |
| Production | `hub.hypemasters.com` | A release, once someone has approved it |

Each server has its own database and secrets. Docker runs the app, PostgreSQL and
[Caddy](https://caddyserver.com), which takes care of HTTPS. GitHub connects with
an SSH key that can only start `deploy.sh`, and that only installs versions
published from `main`.

## Set up a server

Do this once for each server. The examples are for development. For production,
use `hub.hypemasters.com`, `production` and `PRODUCTION_URL` instead.

1. **Rent it.** Ubuntu 24.04 with 2 CPUs and 4 GB of memory is enough. The AI
   agent needs another 4 GB. Only let in TCP ports 22, 80 and 443, and UDP port
   443. Turn on the provider's daily snapshots.

2. **Point the address to it** with an A record. Don't add an AAAA record: over
   IPv6, Docker hides who is visiting, which breaks `ALLOWED_IPS` and rate limits.

3. **Install Docker and this repository**, as root:

   ```sh
   apt-get update && apt-get install -y cron docker.io docker-compose-v2 git
   adduser --disabled-password --gecos "" deploy
   usermod -aG docker deploy
   install -d -o deploy -g deploy /srv/hypehub
   sudo -u deploy git clone https://github.com/maxim-hypemasters/kaneo.git /srv/hypehub
   ```

4. **Fill in the settings.** Everything from here on runs as `deploy`, in this
   folder:

   ```sh
   sudo -iu deploy
   cd /srv/hypehub
   (umask 077 && cp deploy/.env.sample .env)
   nano .env
   ```

   Keep a copy of `.env` in your password manager. Without its `AUTH_SECRET`, a
   restored database can't read the keys that are saved in the app.

5. **Create a key for GitHub**, on your own computer:

   ```sh
   ssh-keygen -t ed25519 -N "" -C github-development -f github-development
   ```

   On the server, add one line to `~/.ssh/authorized_keys`: the text below,
   followed by a space and the content of `github-development.pub`.

   ```text
   restrict,command="/srv/hypehub/deploy/deploy.sh"
   ```

6. **Connect GitHub.** In the repository's settings, create the environment
   `development` with:

   - deployment branches: only `main`. For production, also a required reviewer.
   - secret `DEPLOY_SSH_KEY`: the content of `github-development`. Delete both key
     files from your computer afterwards.
   - variable `DEPLOY_KNOWN_HOSTS`: what this prints on the server:

     ```sh
     echo "hub-dev.hypemasters.com $(cut -d ' ' -f 1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
     ```

   Then add the repository variable `DEVELOPMENT_URL`, for example
   `https://hub-dev.hypemasters.com`. This turns the deploys on.

7. **Install the first version.** Under **Actions**, run **Deploy development**,
   or **Release** for production. The very first build creates the packages
   `kaneo` and `agent-runner` as private, so the server can't download them. Make
   both public in their package settings, then rerun the failed job. A public
   package can't be made private again.

8. **Sign in before anyone else.** Open the site and choose **Continue with
   Google**: the first account becomes the administrator. Create a workspace. Then,
   under **Settings → Administration → Authentication**, enter `hypemasters.com`
   as the allowed domain, let it sign up, and choose the workspace that new people
   join.

   Now open the site to everyone: set `ALLOWED_IPS=0.0.0.0/0` in `.env` and run
   `docker compose up -d`.

9. **Save the database every night:**

   ```sh
   (crontab -l 2>/dev/null; echo '15 3 * * * /srv/hypehub/deploy/backup.sh nightly >/dev/null') | crontab -
   ```

## Deploys

A deploy downloads the new version, saves the database and replaces the app.
Pages load slowly for a few seconds meanwhile.

- **Development** follows `main` by itself.
- **Production:** run **Release**. When its images are ready, **Deploy
  production** waits for approval under **Actions**.

If a deploy fails, the messages are at the end of `deploy.log` on the server;
GitHub's logs are public, so they only show the steps. When the new version
doesn't start, the site is down until you go back or install a fixed one.

**To go back**, run **Deploy production** by hand with the earlier version. All
data stays. If the earlier version can't work with the newer database, restore
the backup from before the update first.

## Backups

`backups/` holds the newest 30 copies of the database, from every deploy and every
night. They are on the same disk as the database, so the provider's snapshots are
the copy that survives losing the server. Uploaded files are in the S3 bucket and
need their own backup there.

To restore one, stop the app, replace the database and install the version that
the backup belongs to. Everything entered after the backup is lost.

```sh
docker compose stop kaneo
docker compose exec -T postgres sh -c \
  'pg_restore --clean --if-exists --create --exit-on-error -U "$POSTGRES_USER" -d postgres' \
  <backups/20261222T031500Z-nightly.dump
deploy/deploy.sh 3.0.0
```
