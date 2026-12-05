import type { SQL } from "void/db";
import type { ModuleManifest } from "./types";

/** 受付が成立した申込 */
export interface AcceptedApplication {
  campaignId: string;
  userId?: string;
  applicationId: number;
  /** 申込者に見せる受付番号（例：K7Q2-M9XD） */
  receiptCode: string;
  email: string;
  payload: Record<string, string>;
  /** 書類リンクなど、受付後メールに使う公開オリジン */
  origin: string;
}

/** 送信を検証するときに渡すもの */
export interface SubmissionContext {
  campaignId: string;
  /** フォームの送信内容（モジュールの追加項目を含む） */
  body: Record<string, unknown>;
  /** 送信元 IP（Cloudflare の CF-Connecting-IP。ローカルでは null） */
  ip: string | null;
  userId?: string;
}

/** モジュールのサーバー側フック。どれも任意 */
export interface ServerModule {
  manifest: ModuleManifest;
  /** Copy only campaign-scoped configuration; never copy operational records. */
  copyCampaignSettings?: (fromId: string, toId: string) => Promise<void>;
  /** Remove only configuration copied to a newly created campaign after a partial copy failure. */
  removeCampaignSettings?: (campaignId: string) => Promise<void>;
  /**
   * 送信の検証（bot 対策など）。DB に触る前に呼ばれる。断るなら利用者に見せる理由を返す
   */
  verifySubmission?: (ctx: SubmissionContext) => Promise<string | null>;
  /** 公開フォームに出す買い手向けの受付設定 */
  buyerInfo?: (campaignId: string) => Promise<{ mode: "guest" | "required"; user: { name: string } | null }>;
  /**
   * 受付条件。返した SQL 条件はすべて AND で結ばれ、申込の INSERT と同じ1文の中で評価される
   * （定員の確認と登録の間に別の申込が割り込まない）
   */
  acceptGuards?: (campaignId: string) => SQL[];
  /** 受付条件で弾かれたとき、利用者に見せる理由。該当しなければ null */
  explainRejection?: (campaignId: string) => Promise<string | null>;
  /**
   * 受付が成立した後の処理（自動締切、確認メールなど）。
   * ここでの失敗は受付を取り消さない（記録して続行する）
   */
  afterAccept?: (application: AcceptedApplication) => Promise<void>;
  /** 受付成立後に利用者を案内する URL。null なら通常の完了画面を使う */
  paymentRedirect?: (application: AcceptedApplication, request: { origin: string }) => Promise<string | null>;
  applicantNotice?: (campaignId: string, receiptCode: string) => Promise<string[]>;
  /**
   * 申込の状態が変わった後の処理（例：発送済で発送通知）。失敗しても状態の変更は取り消さない
   */
  onStatusChange?: (change: {
    campaignId: string; applicationId: number; from: string; to: string; origin?: string;
  }) => Promise<void>;
  /** フォームと管理画面に出す補足（「定員 30 名（残り 12 名）」など） */
  describe?: (campaignId: string) => Promise<string[]>;
  /** フォームのクライアント部品に渡す公開設定（秘密を含めないこと） */
  publicConfig?: () => unknown;
}
