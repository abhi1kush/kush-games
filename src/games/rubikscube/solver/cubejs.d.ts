/** Types for the parts of the vendored cubejs (MIT) that this game uses. */
export interface CubejsCube {
  move(algorithm: string): CubejsCube;
  asString(): string;
  isSolved(): boolean;
  solve(maxDepth?: number): string;
}
interface CubejsStatic {
  new (): CubejsCube;
  fromString(facelets: string): CubejsCube;
  random(): CubejsCube;
  initSolver(): void;
  inverse(algorithm: string): string;
}
declare const Cube: CubejsStatic;
export default Cube;
