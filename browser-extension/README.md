# NexusAI Browser Control Extension (Manifest V3)

Owner-verified, allowlisted voice-controlled browser automation bridge for **Google Chrome** and **Microsoft Edge**.

## Install on Google Chrome
1. Open **`chrome://extensions/`**
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the **`NexusAI/browser-extension`** folder
5. Click the extension icon in the toolbar and click **Copy** next to the **Extension ID**
6. Open **NexusAI → Settings → Browser Control Extension**, paste the Extension ID, and click **Test Connection**

## Install on Microsoft Edge
1. Open **`edge://extensions/`**
2. Enable **Developer mode** (left sidebar toggle)
3. Click **Load unpacked**
4. Select the **`NexusAI/browser-extension`** folder
5. Copy the **Extension ID** from the popup and paste it into **NexusAI → Settings → Browser Control Extension**

## Security Model
- Accepts **only** predefined allowlisted actions (`OPEN_NEW_TAB`, `OPEN_WEBSITE`, `SEARCH_GOOGLE`, `SEARCH_YOUTUBE`, `SEARCH_GITHUB`, `SEARCH_MAPS`, `SWITCH_TAB`, `RETURN_TO_NEXUS`, `CLOSE_TAB` with confirmation, `REOPEN_CLOSED_TAB`, `REFRESH`, `GO_BACK`, `GO_FORWARD`, `SCROLL`, `ZOOM`, `MEDIA_CONTROL`).
- Blocks `javascript:`, `data:`, `file:`, and arbitrary LLM-generated code.
- Restricts `externally_connectable` strictly to NexusAI production and localhost origins.
