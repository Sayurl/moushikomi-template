// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
import coreModule from "./modules/core";
import staffModule from "./modules/staff";
import type { ServerModule } from "./modules/server-types";

export const PRESET_ID = "simple";
export const modules: ServerModule[] = [coreModule, staffModule];
