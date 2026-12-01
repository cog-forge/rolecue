"use client";

import { useId } from "react";
import { motion, useReducedMotion } from "framer-motion";

/*
 * Liquid Dots from Amicro (MIT), adapted for inline status labels.
 * Copyright (c) 2026 SYED SUBHAN UDDIN
 * https://github.com/Subhan-code/Amicro--Micro-transitions-
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

export function LiquidDots() {
  const filterId = useId();
  const reduceMotion = useReducedMotion();

  return (
    <span
      aria-hidden="true"
      className="relative inline-flex h-2 w-4 shrink-0 items-center justify-center"
      style={{ filter: `url("#${filterId}")` }}
    >
      <svg className="absolute size-0">
        <defs>
          <filter id={filterId} x="-50%" y="-100%" width="200%" height="300%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="1" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
              result="goo"
            />
            <feBlend in="SourceGraphic" in2="goo" />
          </filter>
        </defs>
      </svg>
      {[-4, 4].map((start) => (
        <motion.span
          key={start}
          className="absolute size-1.5 rounded-full bg-current"
          initial={{ x: start }}
          animate={{ x: reduceMotion ? start : [start, -start, start] }}
          transition={{
            duration: 2,
            repeat: reduceMotion ? 0 : Infinity,
            ease: "easeInOut",
          }}
        />
      ))}
    </span>
  );
}
