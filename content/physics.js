(function (global) {
  "use strict";

  /**
   * Velocity-based squish-and-stretch hover/press physics for liquid UI controls.
   * No floating cursor bubble — applies fluid optical response strictly to
   * buttons, pills, tabs, and specular highlight tracking on interactive surfaces.
   */
  class LiquidPhysics {
    constructor(options = {}) {
      this.squishFactor = options.squishFactor ?? 0.55;
      this.boundEls = new WeakSet();
    }

    setSquish(squishFactor) {
      if (typeof squishFactor === "number") this.squishFactor = squishFactor;
    }

    /**
     * Binds elastic velocity-based hover squish-and-stretch & specular tracking
     * to an interactive liquid UI element.
     */
    bindInteractive(el) {
      if (!el || this.boundEls.has(el)) return;
      this.boundEls.add(el);
      el.setAttribute("data-liquid-hover", "1");

      let lastX = 0;
      let lastY = 0;
      let lastT = performance.now();
      let sx = 1;
      let sy = 1;
      let tx = 0;
      let ty = 0;
      let rafId = 0;

      const settle = () => {
        sx += (1 - sx) * 0.18;
        sy += (1 - sy) * 0.18;
        tx += (0 - tx) * 0.18;
        ty += (0 - ty) * 0.18;
        el.style.setProperty("--la-el-tx", `${tx.toFixed(2)}px`);
        el.style.setProperty("--la-el-ty", `${ty.toFixed(2)}px`);
        el.style.setProperty("--la-el-sx", sx.toFixed(4));
        el.style.setProperty("--la-el-sy", sy.toFixed(4));
        if (
          Math.abs(sx - 1) > 0.002 ||
          Math.abs(sy - 1) > 0.002 ||
          Math.abs(tx) > 0.05 ||
          Math.abs(ty) > 0.05
        ) {
          rafId = requestAnimationFrame(settle);
        } else {
          rafId = 0;
        }
      };

      const kick = () => {
        if (!rafId) rafId = requestAnimationFrame(settle);
      };

      el.addEventListener("pointerenter", (e) => {
        lastX = e.clientX;
        lastY = e.clientY;
        lastT = performance.now();
        sx = 1 + 0.05 * this.squishFactor;
        sy = 1 - 0.04 * this.squishFactor;
        kick();
      }, { passive: true });

      el.addEventListener("pointermove", (e) => {
        const now = performance.now();
        const dt = Math.max(8, now - lastT);
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        lastT = now;

        const r = el.getBoundingClientRect();
        const relX = (e.clientX - (r.left + r.width / 2)) / Math.max(1, r.width / 2);
        const relY = (e.clientY - (r.top + r.height / 2)) / Math.max(1, r.height / 2);
        el.style.setProperty("--la-hx", `${((relX + 1) * 50).toFixed(1)}%`);
        el.style.setProperty("--la-hy", `${((relY + 1) * 50).toFixed(1)}%`);

        const velX = dx / dt;
        const velY = dy / dt;
        const f = this.squishFactor;
        sx = Math.max(0.9, Math.min(1.14, 1 + (Math.abs(velX) - Math.abs(velY)) * 0.075 * f));
        sy = Math.max(0.9, Math.min(1.14, 1 / sx));
        tx = Math.max(-3.5, Math.min(3.5, relX * 2.5 * f));
        ty = Math.max(-2.5, Math.min(2.5, relY * 2.0 * f));
        kick();
      }, { passive: true });

      el.addEventListener("pointerdown", () => {
        sx = 1 + 0.065 * this.squishFactor;
        sy = 1 - 0.06 * this.squishFactor;
        kick();
      }, { passive: true });

      el.addEventListener("pointerleave", () => {
        kick();
      }, { passive: true });
    }
  }

  global.LiquidPhysics = LiquidPhysics;
})(typeof globalThis !== "undefined" ? globalThis : window);
