/** Adam optimiser (Kingma and Ba) with its usual constants. */
export class Adam {
  private readonly m: Float64Array;
  private readonly v: Float64Array;
  private beta1Power = 1;
  private beta2Power = 1;

  constructor(size: number) {
    this.m = new Float64Array(size);
    this.v = new Float64Array(size);
  }

  step(params: Float64Array, gradient: Float64Array, learningRate: number): void {
    const beta1 = 0.9;
    const beta2 = 0.999;
    this.beta1Power *= beta1;
    this.beta2Power *= beta2;
    for (let i = 0; i < params.length; i++) {
      const g = gradient[i];
      this.m[i] = beta1 * this.m[i] + (1 - beta1) * g;
      this.v[i] = beta2 * this.v[i] + (1 - beta2) * g * g;
      const mHat = this.m[i] / (1 - this.beta1Power);
      const vHat = this.v[i] / (1 - this.beta2Power);
      params[i] -= (learningRate * mHat) / (Math.sqrt(vHat) + 1e-8);
    }
  }
}
