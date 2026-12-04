import React from "react";
import ReactDOM from "react-dom/client";

import { AuthGate } from "./AuthGate";
import App from "./App";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthGate>{(onSignOut) => <App onSignOut={onSignOut} />}</AuthGate>
  </React.StrictMode>
);
