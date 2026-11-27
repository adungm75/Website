import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH } from '@app/shared';
import { randomInt } from 'node:crypto';

/** Draws the join code of a new class (Strategy: tests supply a fixed sequence). */
export interface JoinCodeGenerator {
  next(): string;
}

/** Eight characters from 32: about 10^12 codes, so guessing one is hopeless. */
export class RandomJoinCodeGenerator implements JoinCodeGenerator {
  next(): string {
    let code = '';
    for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
      code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
    }
    return code;
  }
}
