import type { SQL } from "void/db";
import type { ModuleManifest } from "./types";

/** モジュールのサーバー側フック */
export interface ServerModule {
  manifest: ModuleManifest;
  /**
   * 受付条件。返した SQL 条件はすべて AND で結ばれ、申込の INSERT と同じ1文の中で評価される
   * （定員の確認と登録の間に別の申込が割り込まない）
   */
  acceptGuards?: (campaignId: string) => SQL[];
  /** 受付条件で弾かれたとき、利用者に見せる理由。該当しなければ null */
  explainRejection?: (campaignId: string) => Promise<string | null>;
  /** 受付が成立した後の処理（自動締切など） */
  afterAccept?: (campaignId: string) => Promise<void>;
  /** フォームと管理画面に出す補足（「定員 30 名（残り 12 名）」など） */
  describe?: (campaignId: string) => Promise<string[]>;
}
