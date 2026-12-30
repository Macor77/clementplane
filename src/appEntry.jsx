import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import App from "./App.jsx";
import ErrorBoundary from "./ErrorBoundary.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import { installGlobalErrorMonitoring } from "./services/monitoringService.js";
import PwaManager from "./components/pwa/PwaManager.jsx";

installGlobalErrorMonitoring();

const router = createBrowserRouter([{
  path: '*',
  element: <AuthProvider><PwaManager /><App /></AuthProvider>,
}]);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RouterProvider router={router} />
    </ErrorBoundary>
  </React.StrictMode>
);
