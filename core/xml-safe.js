// XML 1.0 forbids most control characters and lone surrogates, but the DOM allows them (a
// <select> may use "\u0000…" as a sentinel value). One of them in the serialized markup makes
// the browser refuse the whole SVG image, so drop them.
export const xmlSafe = (markup) => markup.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
