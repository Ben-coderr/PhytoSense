"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Smartphone,
  Sparkles,
  Download,
  Share2,
  Check,
  Apple,
  Info,
  Leaf,
  Droplets,
  Camera,
  ShieldCheck,
} from "lucide-react";
import InteractiveAppSimulator from "../../components/InteractiveAppSimulator";
import { useLanguage } from "../../i18n/LanguageContext";

import styles from "./demo.module.css";

export default function DemoPage() {
  const { t, isRtl } = useLanguage();
  const [copied, setCopied] = useState(false);

  const handleShare = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div className={`${styles.pageWrapper} ${isRtl ? styles.rtlLayout : ""}`}>
      {/* Top Sub-Bar Navigation */}
      <div className={styles.topBar}>
        <div className={styles.navContainer}>
          <Link href="/" className={styles.backLink}>
            <ArrowLeft size={16} style={isRtl ? { transform: "scaleX(-1)" } : {}} />
            <span>{t.demo.back}</span>
          </Link>

          <div className={styles.topBarActions}>
            <button className={styles.shareBtn} onClick={handleShare}>
              {copied ? <Check size={16} /> : <Share2 size={16} />}
              <span>{copied ? t.demo.copied : t.demo.share}</span>
            </button>
            <a
              href="https://github.com/Ben-coderr/PhytoSense/releases/download/v2.2.0/PhytoSense-2.2.0-arm64-v8a.apk"
              className={styles.apkBtnCompact}
              download
            >
              <Download size={15} />
              <span>{t.demo.apk}</span>
            </a>
          </div>
        </div>
      </div>

      {/* Main Demo Section */}
      <main className={styles.mainSection}>
        <div className={styles.introSection}>
          <div className={styles.badge}>
            <Sparkles size={14} />
            <span>{t.demo.eyebrow}</span>
          </div>

          <h1 className={styles.title}>{t.demo.title}</h1>

          <p className={styles.desc}>{t.demo.desc}</p>

          <div className={styles.calloutBanner}>
            <div className={styles.calloutIcon}>
              <Smartphone size={24} />
            </div>
            <div className={styles.calloutText}>
              <h4>{t.demo.calloutTitle}</h4>
              <p>{t.demo.calloutBody}</p>
            </div>
          </div>
        </div>

        {/* Live Simulator Component */}
        <div className={styles.simulatorContainer}>
          <InteractiveAppSimulator />
        </div>

        {/* Technical Highlights Below Simulator */}
        <section className={styles.specsGrid}>
          <div className={styles.specCard}>
            <div className={styles.specIconBox}>
              <Camera size={22} />
            </div>
            <h3>{t.demo.spec1Title}</h3>
            <p>{t.demo.spec1Desc}</p>
          </div>

          <div className={styles.specCard}>
            <div className={styles.specIconBox}>
              <Droplets size={22} />
            </div>
            <h3>{t.demo.spec2Title}</h3>
            <p>{t.demo.spec2Desc}</p>
          </div>

          <div className={styles.specCard}>
            <div className={styles.specIconBox}>
              <Leaf size={22} />
            </div>
            <h3>{t.demo.spec3Title}</h3>
            <p>{t.demo.spec3Desc}</p>
          </div>

          <div className={styles.specCard}>
            <div className={styles.specIconBox}>
              <ShieldCheck size={22} />
            </div>
            <h3>{t.demo.spec4Title}</h3>
            <p>{t.demo.spec4Desc}</p>
          </div>
        </section>
      </main>
    </div>
  );
}
