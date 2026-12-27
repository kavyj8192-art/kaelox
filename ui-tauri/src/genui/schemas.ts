import { z } from "zod";

const SafeUrlSchema = z
  .string()
  .refine(
    (v) => v === "" || v.startsWith("https://") || v.startsWith("http://") || v.startsWith("/"),
    { message: "URL must use https://, http://, or a relative path" },
  );

export const TelemetryCardPropsSchema = z.object({
  label: z.string().min(1).max(60),
  value: z.union([z.string(), z.number()]).transform(String),
  unit: z.string().max(24).optional(),
  sub: z.string().max(100).optional(),
  status: z.enum(["ok", "warn", "alert", "idle"]).default("ok"),
  percent: z.number().min(0).max(100).optional(),
});

export const SparklineChartPropsSchema = z.object({
  title: z.string().min(1).max(80),
  values: z.array(z.number()).min(2).max(64),
  unit: z.string().max(16).optional(),
  caption: z.string().max(120).optional(),
});

export const DataTablePropsSchema = z.object({
  title: z.string().min(1).max(80),
  columns: z.array(z.string().min(1).max(40)).min(1).max(8),
  rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean()]).transform(String))).max(50),
  badge: z.string().max(24).optional(),
});

export const ActionFormPropsSchema = z.object({
  title: z.string().min(1).max(80),
  description: z.string().min(1).max(280),
  action_command: z.string().min(1).max(200),
  confirm_label: z.string().min(1).max(40).default("Confirm"),
  cancel_label: z.string().max(40).optional(),
  severity: z.enum(["info", "confirm", "high"]).default("confirm"),
});

export const BriefingCardPropsSchema = z.object({
  title: z.string().min(1).max(180),
  summary: z.string().max(400).default(""),
  source: z.string().max(60).optional(),
  score: z.number().min(0).max(10).optional(),
  tag: z.string().max(40).optional(),
  url: SafeUrlSchema.optional(),
  language: z.string().max(12).optional(),
});

export const NoticePropsSchema = z.object({
  tone: z.enum(["info", "ok", "warn", "error"]).default("info"),
  text: z.string().min(1).max(320),
});

export const GENUI_COMPONENT_SCHEMAS = {
  TelemetryCard: TelemetryCardPropsSchema,
  SparklineChart: SparklineChartPropsSchema,
  DataTable: DataTablePropsSchema,
  ActionForm: ActionFormPropsSchema,
  BriefingCard: BriefingCardPropsSchema,
  Notice: NoticePropsSchema,
} as const;

export type GenUiComponentName = keyof typeof GENUI_COMPONENT_SCHEMAS;

export type GenUiNode =
  | { component: "TelemetryCard"; props: z.infer<typeof TelemetryCardPropsSchema> }
  | { component: "SparklineChart"; props: z.infer<typeof SparklineChartPropsSchema> }
  | { component: "DataTable"; props: z.infer<typeof DataTablePropsSchema> }
  | { component: "ActionForm"; props: z.infer<typeof ActionFormPropsSchema> }
  | { component: "BriefingCard"; props: z.infer<typeof BriefingCardPropsSchema> }
  | { component: "Notice"; props: z.infer<typeof NoticePropsSchema> };
