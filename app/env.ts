// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
// 有効なモジュールが使う環境変数。値が無いときの振る舞いは各モジュールが決めるので、すべて optional。
// ローカルでは app/.env、本番では `void secret put <名前>`（ウィザードが代行する）で値を入れる。
import { defineEnv, string } from "void/env";

export default defineEnv({
  // [core] 管理画面の合鍵（Cloudflare Access を使わない場合）。32文字以上のランダムな文字列
  ADMIN_KEY: string().optional(),
  // [core] Cloudflare Access のチームドメイン（例：myteam.cloudflareaccess.com）
  ACCESS_TEAM_DOMAIN: string().optional(),
  // [core] Cloudflare Access アプリケーションの AUD タグ
  ACCESS_AUD: string().optional(),
});
