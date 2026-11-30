/** Where in the input a problem was found. Lines and columns start at 1. */
export interface ErrorPosition {
  line: number;
  column: number;
}

/**
 * Thrown for front matter that can't be parsed, such as invalid YAML,
 * an unknown language, or a refused JavaScript block.
 * `line` and `column` point into the whole file (starting at 1) when known.
 */
export class MdmatterError extends Error {
  /** The problem, without the position. */
  readonly reason: string;
  /** 1-based line in the file, or undefined when no position applies. */
  readonly line: number | undefined;
  /** 1-based column in the file, or undefined when no position applies. */
  readonly column: number | undefined;

  constructor(reason: string, position?: ErrorPosition) {
    super(position ? `${reason} (line ${position.line}, column ${position.column})` : reason);
    this.name = "MdmatterError";
    this.reason = reason;
    this.line = position?.line;
    this.column = position?.column;
  }
}
