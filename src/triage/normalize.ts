// Normalização determinística do texto de um relato: sem acento, sem URL,
// sem id e sem número, para que dois relatos do mesmo bug fiquem parecidos
// mesmo com pedidos, ambientes e links diferentes.

const STOPWORDS = new Set([
  "a", "o", "as", "os", "de", "do", "da", "dos", "das", "e", "em", "no", "na", "nos", "nas", "um", "uma",
  "para", "com", "que", "se", "ao", "por", "nao", "the", "is", "in", "on", "of", "to", "and", "at", "an",
]);

export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b[0-9a-f]{8,}\b/g, " ")
    .replace(/\d+/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** As palavras que importam para comparar dois relatos. */
export function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of normalizeText(text).split(" ")) {
    if (word.length > 2 && !STOPWORDS.has(word)) out.add(word);
  }
  return out;
}
