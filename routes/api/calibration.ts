import { defineHandler } from "void";
import { guard } from "../../src/server/http";
import { calibrationReport } from "../../src/server/store";

export const GET = defineHandler((c) => guard(c, () => calibrationReport(c.req.query("tag"))));
