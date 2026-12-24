import { z } from "zod";
export * from "./scoring.js";
export const login = z
  .object({
    email: z.string().trim().max(254).email().toLowerCase(),
    password: z
      .string()
      .min(8)
      .max(72)
      .refine((p) => new TextEncoder().encode(p).length <= 72),
  })
  .strict();
export const signup = login.extend({
  name: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[^<>]+$/),
});
export type Session = {
  token: string;
  user: { id: string; name: string; email: string; role: "fan" | "admin" };
};

export const teams = ["Mumbai Waves", "Delhi Kites"];
export const players = [
  [
    "A. Mehra",
    "R. Joshi",
    "V. Rao",
    "S. Naik",
    "K. Roy",
    "D. Shah",
    "N. Seth",
    "Z. Khan",
    "H. Jain",
    "M. Lal",
    "P. Das",
  ],
  [
    "S. Bedi",
    "I. Gill",
    "A. Sen",
    "R. Bose",
    "N. Malik",
    "Y. Suri",
    "J. Kapoor",
    "K. Nath",
    "D. Yadav",
    "T. Singh",
    "V. Dutt",
  ],
];
