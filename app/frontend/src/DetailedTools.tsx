import "./theme/tokens.css";
import "./styles/base.css";
import "./styles/lab.css";
import "./styles/redesign.css";
import App from "./app/App";
import React from "react";
import { I18nProvider } from "./i18n";
import "./styles/responsive.css";
import "./styles/station.css";
import "./console/detail.css";

export default function DetailedTools() {
  return (
    <I18nProvider>
      <App />
    </I18nProvider>
  );
}
