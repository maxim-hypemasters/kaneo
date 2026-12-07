const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte);

/**
 * Whether a file's bytes are what its type says: an image starts with its
 * format's signature, and text holds no NUL byte. Images show inline in the
 * report, so nothing else may pass as one.
 */
export function evidenceMatchesType(bytes: Uint8Array, contentType: string) {
  switch (contentType) {
    case "image/png":
      return startsWith(
        bytes,
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      );
    case "image/jpeg":
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case "image/gif":
      return startsWith(bytes, [0x47, 0x49, 0x46, 0x38]);
    case "image/webp":
      return (
        startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
      );
    case "text/plain":
      return !bytes.includes(0);
    default:
      return false;
  }
}
