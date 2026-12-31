import { configure } from "@qp/api-client";

configure({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? "" });
