/**
 * Utilitaires XML (parseur simple basé sur regex, sans dépendance externe)
 */

/** Extrait la valeur du premier élément portant ce tag (avec ou sans préfixe) */
export function extractXmlValue(xml: string, tag: string): string | undefined {
  const regex = new RegExp(`<(?:[^:]+:)?${tag}[^>]*>([\\s\\S]*?)<\\/(?:[^:]+:)?${tag}>`, 'i');
  const match = xml.match(regex);
  return match ? match[1].trim() : undefined;
}

/** Extrait les valeurs de tous les éléments portant ce tag (avec ou sans préfixe) */
export function extractAllXmlValues(xml: string, tag: string): string[] {
  const regex = new RegExp(`<(?:[^:]+:)?${tag}[^>]*>([\\s\\S]*?)<\\/(?:[^:]+:)?${tag}>`, 'gi');
  const results: string[] = [];
  let match;
  while ((match = regex.exec(xml)) !== null) {
    results.push(match[1].trim());
  }
  return results;
}

/** Découpe une réponse PROPFIND en blocs <response> individuels */
export function splitResponses(xml: string): string[] {
  const responses: string[] = [];
  const regex = /<(?:d:|D:)?response[\s>][\s\S]*?<\/(?:d:|D:)?response>/gi;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    responses.push(match[0]);
  }
  return responses;
}
