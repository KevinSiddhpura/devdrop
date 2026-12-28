/** Something that went wrong, in words for the person using the app: what happened, more about it, and what to do. */
export class Problem extends Error {
  constructor(title, detail = '', fix = '') {
    super(title);
    Object.assign(this, { title, detail, fix });
  }
}
