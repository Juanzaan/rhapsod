/** Undoes the escaping of a value in a TeamSpeak command. */
export function unescapeParam(value: string): string {
  return value.replace(/\\(.)/g, (_match, code: string) => {
    switch (code) {
      case "s":
        return " ";
      case "p":
        return "|";
      case "n":
        return "\n";
      case "t":
        return "\t";
      default:
        return code;
    }
  });
}
