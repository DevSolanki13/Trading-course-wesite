import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { clearAdminApiCache } from "../frontend/lib/admin-api";

afterEach(() => {
  cleanup();
  clearAdminApiCache();
});
