export function updateArtifact(version, target) {
  const ext = target.startsWith("darwin-") ? ".zip" : ".exe";
  return "HypeHub-" + version + "-" + target + ext;
}

export function supportsRelease(info, target) {
  // A generic feed can name a prerelease or even an absolute download URL.
  // Accept only the single, relative artifact produced for this installation.
  if (!/^\d+\.\d+\.\d+$/.test(info.version)) return false;
  if (
    info.files?.length !== 1 ||
    info.files[0].url !== updateArtifact(info.version, target) ||
    !info.files[0].sha512 ||
    info.packages
  )
    throw new Error("Unexpected HypeHub release manifest");
  return true;
}
