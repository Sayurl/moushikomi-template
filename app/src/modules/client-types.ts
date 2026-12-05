import type { ReactNode } from "react";

/** モジュールがフォームに足すクライアント側の部品 */
export interface ClientModule {
  id: string;
  /** フォームの送信内容に足す項目名（初期値は空文字） */
  extraFields?: string[];
  /** フォームの送信ボタンの直前に描く部品 */
  FormExtra?: (props: {
    config: unknown;
    setValue: (key: string, value: string) => void;
    /** フォームを送信中なら true。送信が終わったら false に戻る（使い捨てのトークンを作り直す合図に使う） */
    pending: boolean;
  }) => ReactNode;
}
