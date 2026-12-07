import { useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { TicketPercent, X } from "lucide-react";
import { Button, Input } from "../ui/kit";
import { buttonClass, cx, innerRowClass } from "../../lib/siteUi";
import type { AppliedCoupon } from "../../lib/shop";

/**
 * Sipariş özetindeki kupon alanı. Durum (uygulanan kupon, hata) üst bileşende tutulur: alet/poz adımlarına
 * dönülüp gelindiğinde kupon kaybolmasın. Ana sipariş formunun içinde olduğu için Enter siparişi göndermez,
 * kuponu uygular.
 */
const CouponBox = ({
  applied,
  error,
  checking,
  initialCode = "",
  onApply,
  onRemove,
}: {
  applied: AppliedCoupon | null;
  error: string;
  checking: boolean;
  initialCode?: string;
  onApply: (code: string) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(Boolean(initialCode || error));
  const [code, setCode] = useState(initialCode);

  if (applied) {
    return (
      <div className={cx(innerRowClass, "flex items-center gap-3 px-3 py-2.5")}>
        <TicketPercent className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden />
        <div className="flex-1 min-w-0 text-sm">
          <p className="font-semibold text-white truncate">{applied.code}</p>
          <p className="text-emerald-400">{t("pages.shop.checkout.coupon.applied")}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCode("");
            onRemove();
          }}
          aria-label={t("pages.shop.checkout.coupon.remove")}
          className="inline-flex items-center justify-center w-11 h-11 -mr-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
        >
          <X className="w-4 h-4" aria-hidden />
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={buttonClass("link", "sm", "px-0")}>
        <TicketPercent className="w-4 h-4 mr-1.5" aria-hidden />
        {t("pages.shop.checkout.coupon.toggle")}
      </button>
    );
  }

  const submit = () => {
    if (code.trim()) onApply(code.trim());
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div>
      <label htmlFor="coupon-code" className="block text-sm font-medium text-zinc-300 mb-1.5">
        {t("pages.shop.checkout.coupon.label")}
      </label>
      <div className="flex gap-2">
        <Input
          id="coupon-code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyDown={onKeyDown}
          invalid={!!error}
          maxLength={30}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={t("pages.shop.checkout.coupon.placeholder")}
          className="uppercase"
        />
        <Button variant="secondary" onClick={submit} loading={checking} disabled={!code.trim()} className="shrink-0">
          {t("pages.shop.checkout.coupon.apply")}
        </Button>
      </div>
      {error && (
        <p id="coupon-code-error" className="mt-1.5 text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
};

export default CouponBox;
