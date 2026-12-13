import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/global.css";
import { applyWindowMaterial } from "./lib/native/window";
import { installMenuBar, setUpContextMenus } from "./lib/native/menu";

void applyWindowMaterial();
installMenuBar().catch((err: unknown) => console.error("Couldn't set up the menu bar", err));
setUpContextMenus();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
