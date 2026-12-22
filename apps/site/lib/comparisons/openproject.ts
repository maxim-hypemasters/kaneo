import type { Comparison } from "./types";

export const openproject: Comparison = {
  slug: "openproject",
  competitor: "OpenProject",
  category: "open-source",
  title: "Lightweight OpenProject alternative",
  description:
    "HypeHub is a lighter, MIT-licensed OpenProject alternative: one container, SSO included in the free build, and no 25-user minimum for a supported plan.",
  summary:
    "One container instead of a platform, with nothing held back for Enterprise.",
  heading: "The lightweight OpenProject alternative",
  subheading:
    "OpenProject is a serious, mature platform, and it asks for a serious install. HypeHub is one container and a database, MIT licensed, with single sign-on in the free build.",
  verdict:
    "HypeHub is a lighter alternative to OpenProject. Both are open source and self-hostable, but OpenProject's Community edition is GPL and keeps single sign-on, custom branding, and several other features for its Enterprise add-on, whose cloud plans start at a 25-user minimum. HypeHub is MIT licensed with no paid edition and no feature gates.",
  facts: {
    license: "MIT, versus GPLv3 for the OpenProject Community edition",
    hosting: "Both self-host. HypeHub is a single container plus PostgreSQL",
    sso: "Free on every HypeHub build, Enterprise add-on for OpenProject",
    pricing: "$0 self-hosted, cloud from $4 / month with no seat minimum",
  },
  rows: [
    { feature: "License", kaneo: "MIT", them: "GPLv3 (Community)" },
    { feature: "Self-hostable", kaneo: true, them: true },
    { feature: "SSO / OIDC in free build", kaneo: true, them: false },
    { feature: "Paid edition gates features", kaneo: false, them: true },
    { feature: "Gantt charts", kaneo: true, them: true },
    { feature: "Time & cost reporting", kaneo: "Time tracking", them: true },
    { feature: "Setup", kaneo: "Minutes", them: "Involved" },
    { feature: "Cloud minimum users", kaneo: "1", them: "25" },
  ],
  reasons: [
    {
      title: "Nothing is held back for Enterprise",
      body: "OpenProject reserves single sign-on, custom themes, and other capabilities for its Enterprise add-on. HypeHub has one edition, and single sign-on is part of it.",
    },
    {
      title: "Small enough to run yourself",
      body: "HypeHub is one container plus PostgreSQL, deployable with Docker Compose or Helm. OpenProject is a substantially larger Rails application with more moving parts to keep healthy.",
    },
    {
      title: "MIT, not copyleft",
      body: "If you plan to fork HypeHub or build something on top of it commercially, MIT keeps that simple. GPLv3 imposes conditions that some companies would rather avoid.",
    },
  ],
  honestNote:
    "Both tools offer Gantt views. OpenProject goes further with baseline comparisons, budgets, cost reporting, work-package hierarchies, and BIM support. Those are reasons to choose it when project controls go beyond scheduling tasks. HypeHub combines Gantt and calendar planning with boards, custom fields, and time tracking in a smaller setup.",
  faq: [
    {
      question: "Is OpenProject completely free?",
      answer:
        "The Community edition is free and open source under GPLv3, but single sign-on, custom themes, and several other features belong to the Enterprise add-on. Enterprise cloud plans start at 25 users.",
    },
    {
      question: "What is a simpler alternative to OpenProject?",
      answer:
        "HypeHub, Vikunja, and Taiga are all lighter to run. HypeHub is MIT licensed, includes SSO for free, and is a single container plus a PostgreSQL database.",
    },
    {
      question: "Does HypeHub have Gantt charts?",
      answer:
        "Yes. HypeHub has a Gantt view for tasks with start and due dates, alongside calendar, board, and list views. It does not have baseline comparisons, budgets, or cost reporting. If those are central to your work, consider OpenProject.",
    },
    {
      question: "Can I migrate from OpenProject to HypeHub?",
      answer:
        "There is no dedicated importer yet. OpenProject has a full REST API and HypeHub has a documented public API and per-project JSON import, so a scripted migration is realistic. Open an issue on GitHub if you want a supported path.",
    },
  ],
  related: ["redmine", "jira", "taiga", "plane"],
  verifiedOn: "2026-08-19",
  sources: [
    {
      label: "OpenProject pricing",
      href: "https://www.openproject.org/pricing/",
    },
    { label: "HypeHub pricing", href: "/pricing" },
  ],
};
