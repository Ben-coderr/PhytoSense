/**
 * Renders a scientific name the way botanical writing sets one.
 *
 * Two conventions apply, and the catalogue observes neither in storage:
 *
 *   1. Genus is capitalised, the specific epithet is not. The source Excel
 *      stored most names fully lowercase ("thymus ciliatus").
 *   2. The genus and epithet are italic, but the author citation that follows
 *      ("L.", "Asso", "Desf.") is roman, as are the connecting abbreviations
 *      "ssp.", "subsp.", "var." and "x".
 *
 * Doing this in the component rather than in the data leaves the stored name
 * untouched, so search and matching keep working on exactly what the studies
 * recorded.
 */

const CONNECTORS = new Set(["ssp.", "ssp", "subsp.", "subsp", "var.", "var", "f.", "x", "×"]);

/** A token is part of the name itself until a connector or an author appears. */
function splitName(raw: string): { italic: string; roman: string } {
  const tokens = raw.trim().split(/\s+/);
  const italic: string[] = [];
  let cut = tokens.length;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const lower = token.toLowerCase();

    if (CONNECTORS.has(lower)) {
      // "ssp." is roman, but the epithet after it is italic again. Keeping
      // the rest together is close enough and never italicises an author.
      cut = i;
      break;
    }

    // An author citation starts with a capital after the first two tokens,
    // e.g. "Thymus ciliatus Desf." -- but "(R. picroides" style fragments in
    // this data also begin with a bracket.
    if (i >= 2 && (/^[A-Z(]/.test(token) || token.length <= 2)) {
      cut = i;
      break;
    }

    italic.push(token);
  }

  return {
    italic: italic.join(" "),
    roman: tokens.slice(cut === tokens.length ? tokens.length : cut).join(" "),
  };
}

function capitaliseGenus(name: string): string {
  if (!name) return name;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function Binomial({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  if (!name) return null;

  const { italic, roman } = splitName(name);

  return (
    <span className={className}>
      <i className="binomial">{capitaliseGenus(italic)}</i>
      {roman && <span className="binomial-authority"> {roman}</span>}
    </span>
  );
}

/** The plain-text form, for titles, aria labels and anywhere markup cannot go. */
export function binomialText(name: string): string {
  if (!name) return name;
  const { italic, roman } = splitName(name);
  return roman ? `${capitaliseGenus(italic)} ${roman}` : capitaliseGenus(italic);
}
