# Registering DevDrop with Google and Microsoft

**DevDrop is registered with both since 28 December 2026.** This is how it was done, for a copy of your own or if it ever has to be done again.

Google and Microsoft only let apps in that they know. The maker of DevDrop registers it once with each, and everybody who uses the app then just signs in. Until that's done, the app shows Google Drive and OneDrive as "Not in this version yet".

You can do one now and the other later. Both are free.

## Google Drive

1. Open the [Google Cloud console](https://console.cloud.google.com/) and make a new project named `DevDrop`.
2. Open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and choose **Enable**.
3. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and choose **Get started**. Fill in the name `DevDrop` and your email address, and choose **External** as the audience.

   Don't choose **Personal**: it only lets in the one account that made the project, and that can't be changed later.
4. Under **Data access**, add the scope `https://www.googleapis.com/auth/drive`.
5. Under **Branding**, fill in the home page `https://devdrop.kevinsidd.dev`, its privacy policy and its terms. They come from the `site/` folder. Google needs them before the next step.
6. Under **Audience**, choose **Publish app**. Now every Google account can connect. Before that, only test users can, and Google ends their sign-ins after 7 days.
7. Under **Clients**, choose **Create client**, and **Desktop app** as the type. Copy the **client ID** and the **client secret**. Google says that a new client can take from 5 minutes to a few hours to work.

Until Google has verified the app, it warns people that it isn't verified. They can go on under **Advanced**. Without verification, at most 100 people can ever connect. Verification removes both. This scope is a restricted one, so Google may ask for a security assessment too, depending on whether files from Google Drive pass through a server. In DevDrop they don't: the app talks to Google directly.

Google checks the app against `site/privacy.html`. If the app starts to keep, send or log anything new, change that page in the same pull request.

## OneDrive

1. Open [App registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) in the Microsoft Entra admin center and choose **New registration**. Microsoft may ask for a free Azure account first.
2. Use the name `DevDrop`, and choose **Accounts in any organizational directory and personal Microsoft accounts**. Leave the redirect URI empty and choose **Register**.
3. Under **Authentication**, choose **Add a platform**, then **Mobile and desktop applications**. Enter `http://localhost` as the redirect URI and choose **Configure**.
4. Copy the **Application (client) ID** from the overview. OneDrive needs no secret.

Personal accounts can connect right away. For work and school accounts, an administrator may have to allow DevDrop first, because its publisher isn't verified by Microsoft.

## Putting them into the app

Open **Settings > Secrets and variables > Actions** of the repository on GitHub, and add these with **New repository secret**:

| Name | Value |
|---|---|
| `DEVDROP_GOOGLE_CLIENT_ID` | The client ID of Google |
| `DEVDROP_GOOGLE_CLIENT_SECRET` | The client secret of Google |
| `DEVDROP_MICROSOFT_CLIENT_ID` | The application (client) ID of Microsoft |

The next Windows build has them. Google treats the secret of a desktop app as public, because anyone can read it in the app. It's only kept out of the code so that scanners don't raise an alarm about it.

To try them while working on the app, set the same names as environment variables before `npm start`.
