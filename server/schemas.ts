import { z } from "zod";

export const authSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
});

export const reportSchema = z.object({
  title: z.string().trim().min(5).max(100),
  category: z.enum(["Waste", "Water", "Air", "Wildlife", "Noise", "Other"]),
  description: z.string().trim().min(15).max(1200),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  location: z.string().trim().min(2).max(120),
});

export const statusSchema = z.object({
  status: z.enum(["received", "in_progress", "resolved"]),
  note: z.string().trim().min(3).max(240),
});
