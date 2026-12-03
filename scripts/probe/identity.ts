// Which GitHub identity each program runs as. The agent's steps use the token in GH_TOKEN; the person's steps use
// their own gh login, so every token variable is removed for them (gh prefers those to stored credentials).
// git runs as the agent only, with the token in an environment-only header: never in arguments, a remote URL
// or a credential store, and with every credential helper switched off so no stored login is used instead.

const TOKEN_VARIABLES = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"];

export function personEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const copy: NodeJS.ProcessEnv = { ...env, GH_PROMPT_DISABLED: "1" };
  for (const name of TOKEN_VARIABLES) delete copy[name];
  return copy;
}

export function agentEnv(env: NodeJS.ProcessEnv, token: string): NodeJS.ProcessEnv {
  return { ...personEnv(env), GH_TOKEN: token };
}

export function gitEnv(env: NodeJS.ProcessEnv, token: string): NodeJS.ProcessEnv {
  const basic = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
  return {
    ...personEnv(env),
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    GIT_CONFIG_COUNT: "2",
    // An empty helper value clears the helpers configured anywhere else.
    GIT_CONFIG_KEY_0: "credential.helper",
    GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: "http.https://github.com/.extraheader",
    GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${basic}`,
  };
}
