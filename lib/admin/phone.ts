import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/min";

const names = new Intl.DisplayNames(["en"], { type: "region" });
export const phoneCountries = getCountries()
  .map((country) => ({
    value: country,
    name: names.of(country) ?? country,
    callingCode: getCountryCallingCode(country),
    flag: String.fromCodePoint(
      ...[...country].map((letter) => 127397 + letter.charCodeAt(0)),
    ),
    label: `${names.of(country) ?? country} +${getCountryCallingCode(country)}`,
  }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

export function phoneParts(value: string, preferred?: CountryCode) {
  const parsed = parsePhoneNumberFromString(value, {
    defaultCountry: preferred ?? "US",
    extract: false,
  });
  const sameCallingCode =
    preferred &&
    parsed?.countryCallingCode === getCountryCallingCode(preferred);
  const country = sameCallingCode
    ? preferred
    : (parsed?.country ?? preferred ?? "US");
  const prefix = `+${getCountryCallingCode(country)}`;
  return {
    country,
    national:
      parsed?.nationalNumber.toString() ??
      (value.startsWith(prefix) ? value.slice(prefix.length) : value).replace(
        /\D/g,
        "",
      ),
  };
}

export function internationalPhone(country: CountryCode, national: string) {
  const digits = national.replace(/\D/g, "");
  if (!digits) return "";
  const parsed = parsePhoneNumberFromString(digits, {
    defaultCountry: country,
    extract: false,
  });
  return (
    parsed?.number.toString() ?? `+${getCountryCallingCode(country)}${digits}`
  );
}
