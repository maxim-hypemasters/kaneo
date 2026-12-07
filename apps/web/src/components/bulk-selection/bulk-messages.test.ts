import { loadLocale, supportedLocales } from "@i18n/resources";
import i18next from "i18next";
import { describe, expect, it } from "vite-plus/test";

const BULK_MESSAGE_KEYS = [
  "tasks:bulk.moveToBacklogSuccess",
  "tasks:bulk.moveToBoardSuccess",
  "tasks:bulk.deleteSuccess",
  "tasks:bulk.archiveSuccess",
  "tasks:bulk.updateSuccess",
  "tasks:bulk.assignSuccess",
  "tasks:bulk.addLabelSuccess",
  "tasks:archive.success",
  "tasks:backlog.moveAllSuccess",
] as const;

async function createTranslator(locale: (typeof supportedLocales)[number]) {
  const instance = i18next.createInstance();
  await instance.init({
    lng: locale,
    fallbackLng: false,
    resources: { [locale]: (await loadLocale(locale)) as never },
    interpolation: { escapeValue: false },
  });
  return instance.t.bind(instance);
}

describe("bulk task messages", () => {
  it("uses singular wording for one task in en-US", async () => {
    const t = await createTranslator("en-US");

    expect(BULK_MESSAGE_KEYS.map((key) => t(key, { count: 1 }))).toEqual([
      "1 task moved to backlog",
      "1 task moved to board",
      "1 task deleted",
      "1 task archived",
      "1 task updated",
      "1 task assigned",
      "Label added to 1 task",
      "Archived 1 task",
      "Moved 1 task to To Do",
    ]);
  });

  it("keeps plural wording for several tasks in en-US", async () => {
    const t = await createTranslator("en-US");

    expect(BULK_MESSAGE_KEYS.map((key) => t(key, { count: 3 }))).toEqual([
      "3 tasks moved to backlog",
      "3 tasks moved to board",
      "3 tasks deleted",
      "3 tasks archived",
      "3 tasks updated",
      "3 tasks assigned",
      "Label added to 3 tasks",
      "Archived 3 tasks",
      "Moved 3 tasks to To Do",
    ]);
  });

  it.each(supportedLocales)("resolves every count in %s", async (locale) => {
    const t = await createTranslator(locale);

    for (const key of BULK_MESSAGE_KEYS) {
      for (const count of [1, 2, 3, 5, 21]) {
        const message = t(key, { count });
        expect(message).not.toBe(key);
        expect(message).toContain(String(count));
      }
    }
  });
});
