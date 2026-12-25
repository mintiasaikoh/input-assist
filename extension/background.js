// アイコンを押したらサイドパネルを開くだけ。ページには何も入れない。
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
