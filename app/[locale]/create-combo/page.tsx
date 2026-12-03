import { useTranslations } from "next-intl";

export default function CreateCombo() {
  const t = useTranslations("App");
  return <div>{t("createCombo")}</div>;
}
