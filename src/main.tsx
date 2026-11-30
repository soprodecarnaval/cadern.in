import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./tsx/App";
import { errorLog, installErrorLog } from "./lib/errorLog";
// Self-hosted (latin subset): the design's Light, Medium and Bold plus the
// weights Bootstrap's text classes use. Replaces the Google Fonts request.
import "@fontsource/inter/latin-300.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "./styles/global.css";

import "bootstrap/dist/css/bootstrap.css";
import { app } from "./firebase";
import { AuthProvider } from "./auth";
import { CollectionProvider } from "./CollectionContext";
// Recent errors go along with a report from the footer.
installErrorLog(errorLog, window, console);
console.log("Firebase app initialized:", app.name, app.options.projectId);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <CollectionProvider>
          <App />
        </CollectionProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
