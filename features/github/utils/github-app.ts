import {App} from "octokit";

let githubApp:App | null = null;


export function getGithubApp(){
    if(!githubApp){
        githubApp = new App({
            appId:process.env.GITHUB_APP_ID!,
            privateKey: process.env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, "\n"),
            webhooks:{
                secret:process.env.GITHUB_WEBHOOK_SECRET!
            }
        })
    }

    return githubApp;
}

export function getGithubInstallUrl(userId: string) {
    // The slug in the app's public URL: github.com/apps/<slug>. Must be the same app as GITHUB_APP_ID.
    const slug = (process.env.GITHUB_APP_NAME || "sudhanshu-code-preview-952511").toLowerCase();
    const url = new URL(`https://github.com/apps/${slug}/installations/new`);
    // `state` round-trips through GitHub so we can link the installation to this user.
    url.searchParams.set("state", userId);
    return url.toString();
  }
  