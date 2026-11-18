import "./theme/tokens.css";
import "./styles/base.css";
import "./styles/lab.css";
import "./styles/redesign.css";
import App from "./app/App";
import React from "react";
import { I18nProvider } from "./i18n";
import "./styles/responsive.css";
import "./styles/station.css";

export default function DetailedTools() {
  return (
    <I18nProvider>
      <a className="console-return" href="/">
        ← CS2 / Demo Lab
      </a>
      <App
        onShowEntrance={() => location.assign("/")}
        onLaunchHandled={() => {}}
        homeOpen={false}
      />
    </I18nProvider>
  );
}
