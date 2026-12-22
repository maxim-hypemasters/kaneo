import { copyFile, cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import metadata from "../package.json" with { type: "json" };
import { installProviders } from "./providers.mjs";

export async function stageApp(temp) {
  // This allowlist is also the boundary between the package and the checkout.
  const src = join(temp, "desktop", "src");
  const web = join(temp, "web", "public");
  await cp("src", src, { recursive: true });
  await mkdir(web, { recursive: true });
  for (const logo of ["logo-dark.svg", "logo-light.svg"])
    await copyFile("../web/public/" + logo, join(src, "start", logo));
  await copyFile(
    "../web/public/hypehub-chat.mjs",
    join(web, "hypehub-chat.mjs"),
  );
  await copyFile("../../LICENSE", join(temp, "LICENSE"));
  await writeFile(
    join(temp, "package.json"),
    JSON.stringify({
      name: "hypehub",
      productName: metadata.productName,
      author: metadata.productName,
      description: metadata.description,
      license: metadata.license,
      version: metadata.version,
      main: "desktop/src/main.mjs",
      type: "module",
      private: true,
    }),
  );
}

export async function installResources(resources, platform, arch) {
  const mac = platform === "darwin";
  const icons = mac
    ? ["HypeHubTemplate.png", "HypeHubTemplate@2x.png"]
    : ["HypeHub.ico"];
  for (const icon of icons)
    await copyFile(join("assets", icon), join(resources, icon));
  await installProviders(resources, platform, arch);
}
