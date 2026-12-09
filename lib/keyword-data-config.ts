import "server-only";
import { getSetting, setSetting } from "./settings";
import { seal, open } from "./secret-box";
import { cleanKeywordConfig, KEYWORD_DATA_DEFAULTS, type KeywordDataConfig } from "./keyword-data-math";

const KEY = "keyword_data_config", PURPOSE = "keyword-data-config";

/** Search volume + DataForSEO settings, stored encrypted together (the DataForSEO password is a secret). */
export async function getKeywordDataConfig(): Promise<KeywordDataConfig> {
  const value = await getSetting(KEY);
  let saved: Partial<KeywordDataConfig> = {};
  if (value) { try { saved = JSON.parse(open(PURPOSE, value)); } catch { saved = {}; } }
  return cleanKeywordConfig({
    ...KEYWORD_DATA_DEFAULTS,
    dataforseoLogin: process.env.DATAFORSEO_LOGIN ?? "",
    dataforseoPassword: process.env.DATAFORSEO_PASSWORD ?? "",
    ...saved,
  });
}

export async function saveKeywordDataConfig(config: KeywordDataConfig) {
  await setSetting(KEY, seal(PURPOSE, JSON.stringify(cleanKeywordConfig(config))));
}
