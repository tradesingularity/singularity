declare module 'bn.js' {
  export default class BN {
    constructor(value: string | number);
    toString(): string;
  }
}
