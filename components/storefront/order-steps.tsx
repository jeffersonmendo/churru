import Image from "next/image";
import type { StorefrontCopy } from "@/lib/storefront/copy";
import { Arrow, WhatsAppMark } from "./shared";

function ComboIllustration() {
  return (
    <div className="store-step-combo">
      {[
        ["/drink-maltin-polar.png", "drink"],
        ["/sauce-guasacaca.png", "sauce"],
        ["/sauce-pink.png", "second-sauce"],
        ["/churro-cheese.png", "churro"],
      ].map(([src, position]) => (
        <Image
          key={position}
          src={src}
          alt=""
          width={320}
          height={320}
          sizes="(max-width: 760px) 45vw, 280px"
          className="store-step-product"
          data-position={position}
        />
      ))}
    </div>
  );
}

function MessageIllustration({ t }: { t: StorefrontCopy }) {
  return (
    <div className="store-step-chat">
      <div className="store-step-chat-pattern">
        {Array.from({ length: 20 }, (_, index) => (
          <span key={index}>
            <WhatsAppMark />
          </span>
        ))}
      </div>
      <div className="store-step-phone">
        <svg viewBox="0 0 160 284" fill="none">
          <rect
            className="store-step-phone-frame"
            x="10"
            y="4"
            width="140"
            height="276"
            rx="23"
            fill="var(--card)"
            stroke="var(--foreground)"
            strokeWidth="2.5"
          />
          <rect
            x="16"
            y="78"
            width="128"
            height="160"
            rx="4"
            fill="var(--background)"
          />
          <rect
            x="62"
            y="15"
            width="36"
            height="6"
            rx="3"
            fill="var(--foreground)"
          />
          <path
            d="m27 47-4 4 4 4M125 46v10m-5-5h10"
            stroke="var(--brand-whatsapp)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path d="M17 76H143" stroke="var(--border)" strokeOpacity=".65" />
          <image
            className="store-step-brand"
            href="/churru-mark.svg"
            x="34"
            y="39"
            width="18"
            height="18"
          />
          <text
            x="58"
            y="50"
            fill="var(--foreground)"
            fontSize="10"
            fontWeight="750"
          >
            Churru
          </text>
          <path
            d="M58 59h26"
            stroke="var(--brand-whatsapp)"
            strokeOpacity=".35"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <rect
            x="23"
            y="91"
            width="83"
            height="36"
            rx="9"
            fill="var(--card)"
            stroke="var(--border)"
            strokeOpacity=".5"
          />
          <path
            d="M33 104H92M33 114H75"
            stroke="var(--border)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            className="store-step-message"
            d="M37 148a9 9 0 0 1 9-9h81a9 9 0 0 1 9 9v43l5 7H46a9 9 0 0 1-9-9z"
            fill="var(--store-step-green)"
          />
          <text
            x="46"
            y="157"
            fill="var(--brand-whatsapp)"
            fontSize="9"
            fontWeight="650"
          >
            {t.orderPreview}
          </text>
          <path
            d="M47 169H120M47 179H99"
            stroke="var(--brand-whatsapp)"
            strokeOpacity=".28"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="m112 188 2 2 4-4m-1 2 2 2 4-4"
            stroke="var(--brand-whatsapp)"
            strokeOpacity=".6"
            strokeWidth="1.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="23"
            y="211"
            width="43"
            height="21"
            rx="10.5"
            fill="var(--card)"
            stroke="var(--border)"
            strokeOpacity=".5"
          />
          <g fill="var(--muted-foreground)" opacity=".45">
            <circle cx="35" cy="221.5" r="2" />
            <circle cx="44" cy="221.5" r="2" />
            <circle cx="53" cy="221.5" r="2" />
          </g>
          <rect
            x="23"
            y="244"
            width="86"
            height="21"
            rx="10.5"
            fill="var(--muted)"
          />
          <circle
            className="store-step-send"
            cx="125"
            cy="254.5"
            r="10.5"
            fill="var(--brand-whatsapp)"
          />
          <path d="m120 254 10-4-3 10-2-4-5-2Z" fill="var(--card)" />
          <path
            d="M63 273h34"
            stroke="var(--foreground)"
            strokeOpacity=".3"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}

function PickupIllustration() {
  return (
    <div className="store-step-pickup-scene">
      <svg className="store-step-pickup" viewBox="0 0 320 300" fill="none">
        <defs>
          <linearGradient
            id="store-pickup-paper"
            x1="95"
            y1="113"
            x2="226"
            y2="257"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#f3d4a4" />
            <stop offset=".48" stopColor="#e8bd84" />
            <stop offset="1" stopColor="#dba66b" />
          </linearGradient>
          <linearGradient
            id="store-pickup-side"
            x1="211"
            y1="98"
            x2="253"
            y2="245"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#c28e55" />
            <stop offset="1" stopColor="#a9703f" />
          </linearGradient>
          <linearGradient
            id="store-pickup-handle"
            x1="116"
            y1="57"
            x2="174"
            y2="111"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#bf8850" />
            <stop offset=".5" stopColor="#e8bd84" />
            <stop offset="1" stopColor="#ad743f" />
          </linearGradient>
          <radialGradient id="store-pickup-shadow">
            <stop stopColor="#80502c" stopOpacity=".22" />
            <stop offset="1" stopColor="#80502c" stopOpacity="0" />
          </radialGradient>
        </defs>

        <ellipse
          cx="165"
          cy="272"
          rx="112"
          ry="17"
          fill="url(#store-pickup-shadow)"
        />
        <ellipse cx="163" cy="265" rx="78" ry="5" fill="#80502c" opacity=".1" />

        {/* Back rim, opening and tissue sit behind the front panel. */}
        <path d="m77 91 130-13 31 22-140 16-21-25Z" fill="#c18b52" />
        <path d="m87 94 119-12 22 16-128 13-13-17Z" fill="#996437" />
        <path
          d="M143 94V57a23 23 0 0 1 46 0v39"
          stroke="#af7944"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M143 94V57a23 23 0 0 1 46 0v39"
          stroke="#dbb17c"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <g
          className="store-step-bag-tissue"
          stroke="#e8dece"
          strokeWidth=".8"
          strokeLinejoin="round"
        >
          <path
            d="m98 110-15-37 20 4 12-18 17 18 16-9 16 34-66 8Z"
            fill="#fffdf8"
          />
          <path
            d="m150 104 14-37 17 8 17-14 16 15 12-2-12 30h-64Z"
            fill="#f8f1e6"
          />
          <path
            d="m99 85 8 22m8-36 12 32m37-23-7 20m37-26-10 28m18-19-5 18"
            stroke="#d9cdbb"
          />
        </g>

        {/* The gusset and folded base give the bag its depth. */}
        <g className="store-step-bag-body" strokeLinejoin="round">
          <path
            d="m210 99 28 1 14 146-27 15-15-162Z"
            fill="url(#store-pickup-side)"
            stroke="#b5824c"
          />
          <path
            d="m227 109 7 126 18 11-18-2-9 17 2-152Z"
            fill="#996437"
            opacity=".22"
          />
          <path
            d="m78 92 132 7 15 162-133 6-14-175Z"
            fill="url(#store-pickup-paper)"
            stroke="#c18c53"
            strokeWidth="1.2"
          />
          <path d="m78 92 16 18 117-9-1-2-132-7Z" fill="#f7dbb2" />
          <path d="m94 110 116-9" stroke="#b98650" strokeOpacity=".55" />
          <path
            d="m92 267 12-15 109-5 12 14-133 6Z"
            fill="#b57d46"
            opacity=".2"
          />
          <path
            d="m91 119 11 125-10 23m118-153 4 120 11 27M103 252l110-5"
            stroke="#ad7946"
            strokeOpacity=".3"
          />
          <path
            d="m98 124 9 117m2-5 8 7m89-116 6 102"
            stroke="#fff4de"
            strokeOpacity=".38"
            strokeLinecap="round"
          />
        </g>

        {/* Reinforced handle tabs and a two-tone paper cord. */}
        <path
          d="M116 118V72a27 27 0 0 1 54 0v43"
          stroke="#966136"
          strokeOpacity=".2"
          strokeWidth="9"
          strokeLinecap="round"
          transform="translate(1 2)"
        />
        <g fill="#cd995f" stroke="#b37b43" strokeOpacity=".3">
          <rect x="108" y="106" width="17" height="19" rx="3" />
          <rect x="162" y="103" width="17" height="19" rx="3" />
        </g>
        <path
          d="M116 118V72a27 27 0 0 1 54 0v43"
          stroke="url(#store-pickup-handle)"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M115 116V72a28 28 0 0 1 27-28"
          stroke="#fae3c1"
          strokeOpacity=".65"
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        <g className="store-step-bag-brand" transform="rotate(-3 151 189)">
          <circle cx="151" cy="173" r="25" fill="#fffaf3" fillOpacity=".72" />
          <image
            href="/churru-mark.svg"
            x="136"
            y="159"
            width="30"
            height="28"
          />
          <text
            x="151"
            y="220"
            textAnchor="middle"
            fill="#a64317"
            fontSize="27"
            fontWeight="800"
            letterSpacing="-1.5"
          >
            churru.
          </text>
          <path
            d="M133 230h36"
            stroke="#a64317"
            strokeOpacity=".4"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>

        <g className="store-step-pickup-receipt" transform="rotate(9 239 206)">
          <path
            d="M215 164h54v88l-4-3-5 3-5-3-5 3-5-3-5 3-5-3-5 3-5-3-5 3-5-3V164Z"
            fill="#80502c"
            opacity=".12"
            transform="translate(2 3)"
          />
          <path
            d="M215 164h54v88l-4-3-5 3-5-3-5 3-5-3-5 3-5-3-5 3-5-3-5 3-5-3V164Z"
            fill="var(--card)"
            stroke="#e5dacb"
            strokeWidth="1"
          />
          <path d="M234 161h16v7h-16z" fill="#e8bd84" fillOpacity=".7" />
          <circle cx="242" cy="187" r="12" fill="var(--store-step-green)" />
          <path
            d="m237 187 3 3 7-7"
            stroke="var(--brand-whatsapp)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M226 211h31m-31 7h23"
            stroke="#d8cdbd"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path d="M226 228h31" stroke="#e8dece" strokeDasharray="2 3" />
          <g stroke="#bba991" strokeWidth="1.3">
            <path d="M227 235v6m3-6v6m4-6v6m2-6v6m4-6v6m3-6v6m2-6v6m4-6v6m3-6v6m3-6v6" />
          </g>
        </g>
      </svg>
    </div>
  );
}

export function OrderSteps({ t }: { t: StorefrontCopy }) {
  const steps = [
    { title: t.step1, description: t.step1Note, art: <ComboIllustration /> },
    {
      title: t.step2,
      description: t.step2Note,
      art: <MessageIllustration t={t} />,
    },
    { title: t.step3, description: t.step3Note, art: <PickupIllustration /> },
  ];

  return (
    <section className="store-order-steps" aria-labelledby="store-order-title">
      <div className="store-section-heading">
        <span className="store-order-eyebrow">{t.howToOrder}</span>
        <h2 id="store-order-title">{t.orderTitle}</h2>
        <p>{t.orderNote}</p>
      </div>
      <ol className="store-order-list" role="list">
        {steps.map((step, index) => (
          <li className="store-order-step" key={step.title}>
            <div className="store-step-art" aria-hidden="true">
              {step.art}
            </div>
            <div className="store-step-copy">
              <span className="store-step-number" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3>{step.title}</h3>
              <p>{step.description}</p>
            </div>
            {index < steps.length - 1 && (
              <span className="store-step-connector" aria-hidden="true">
                <Arrow />
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
