import { useTranslations } from "next-intl";

export default function Home() {
  const t = useTranslations("App");
  return <div>{t("home")}</div>;
}
