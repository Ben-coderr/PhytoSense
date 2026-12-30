"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Leaf, Menu, X } from "lucide-react";
import { useLanguage } from "../i18n/LanguageContext";
import { Language } from "../i18n/translations";

export default function NavBar() {
  const pathname = usePathname();
  const { language, setLanguage, t } = useLanguage();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const close = () => setIsMobileMenuOpen(false);

  const demoLabel =
    language === "ar" ? "التجربة" : language === "fr" ? "Démo" : "Demo";

  return (
    <nav className="navbar">
      <div className="navbar-container">
        <Link href="/" className="navbar-logo" onClick={close}>
          <span className="logo-icon-wrapper">
            <Leaf size={20} strokeWidth={2} />
          </span>
          <span className="navbar-title">PhytoSense</span>
        </Link>

        <button
          className="burger-btn"
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          aria-label="Toggle menu"
          aria-expanded={isMobileMenuOpen}
        >
          {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <div className={`navbar-links ${isMobileMenuOpen ? "mobile-open" : ""}`}>
          <Link
            href="/"
            className="nav-link"
            aria-current={pathname === "/" ? "page" : undefined}
            onClick={close}
          >
            {t.nav.home}
          </Link>
          <Link
            href="/demo"
            className="nav-link"
            aria-current={pathname === "/demo" ? "page" : undefined}
            onClick={close}
          >
            {demoLabel}
          </Link>

          <select
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value as Language);
              close();
            }}
            className="lang-select"
            aria-label="Language"
          >
            <option value="en">English</option>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
          </select>

          <Link href="/dashboard" className="btn-primary nav-btn" onClick={close}>
            {t.nav.dashboard}
          </Link>
        </div>
      </div>
    </nav>
  );
}
