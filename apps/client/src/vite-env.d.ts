interface ImportMetaEnv {
  /** Version of the core image this shell is built into. */
  readonly VITE_SANCTUM_VERSION?: string;
  /** Origin of the core, such as http://127.0.0.1:4100. Unset: the page's own origin. */
  readonly VITE_SANCTUM_CORE_URL?: string;
}
