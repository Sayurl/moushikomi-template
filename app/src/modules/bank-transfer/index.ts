import { db, eq } from "void/db";
import { applications, campaigns, payments } from "../core/schema";
import type { ServerModule } from "../server-types";
import { changeStatus } from "../../status/change";
import { bankTransferSettings } from "./schema";
import { manifest } from "./manifest";

const bankTransfer: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const [settings] = await db.select().from(bankTransferSettings)
      .where(eq(bankTransferSettings.campaignId, fromId));
    if (settings) await db.insert(bankTransferSettings).values({ ...settings, campaignId: toId });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(bankTransferSettings).where(eq(bankTransferSettings.campaignId, campaignId));
  },
  async afterAccept({ campaignId, applicationId }) {
    const [campaign] = await db.select({ priceYen: campaigns.priceYen }).from(campaigns)
      .where(eq(campaigns.id, campaignId));
    if (!campaign?.priceYen) return;
    await db.insert(payments).values({
      applicationId, method: "bank_transfer", amount: campaign.priceYen, status: "created",
    });
    await changeStatus(campaignId, applicationId, "awaiting_payment", "bank-transfer");
  },
  async applicantNotice(campaignId, receiptCode) {
    const [settings] = await db.select().from(bankTransferSettings)
      .where(eq(bankTransferSettings.campaignId, campaignId));
    const [payment] = await db.select({ amount: payments.amount, createdAt: payments.createdAt })
      .from(payments).innerJoin(applications, eq(payments.applicationId, applications.id))
      .where(eq(applications.receiptCode, receiptCode));
    if (!settings || !payment) return [];
    const due = new Date(`${payment.createdAt.replace(" ", "T")}Z`);
    due.setUTCDate(due.getUTCDate() + settings.deadlineDays);
    const account = settings.account;
    return [
      "【銀行振込のご案内】",
      `銀行：${account.bankName}　支店：${account.branchName}`,
      `口座：${account.accountType} ${account.accountNumber}`,
      `名義：${account.accountHolder}`,
      `金額：${payment.amount}円`,
      `お振込み期限：${due.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" })}`,
      `振込依頼人名の先頭に、受付番号（ハイフンなし）の「${receiptCode.replaceAll("-", "")}」を` +
        "付けてください（例：" + `${receiptCode.replaceAll("-", "")} ヤマダタロウ）。`,
    ];
  },
};

export default bankTransfer;
