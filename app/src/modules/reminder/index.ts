import type { ServerModule } from "../server-types";
import { manifest } from "./manifest";
// 構成一覧からも参照されるため、DB とメール送信を行う runner はここへ import しない。
const reminder: ServerModule = { manifest };

export default reminder;
