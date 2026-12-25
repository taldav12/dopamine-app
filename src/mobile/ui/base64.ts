/** Bytes and base64, as Android gets and gives files. */

export function bytesToBase64(bytes: Uint8Array): string {
    // In pieces: String.fromCharCode can't take millions of arguments at once.
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

export function textToBase64(text: string): string {
    return bytesToBase64(new TextEncoder().encode(text));
}

/** Throws when the text isn't base64. */
export function base64ToBytes(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}
