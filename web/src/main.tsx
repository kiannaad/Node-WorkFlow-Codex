import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.js";
import { takeToken } from "./api.js";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import "./desktop-theme.css";

takeToken();
createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
