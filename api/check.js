export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { target, cookie } = req.body || {};

  if (!target || !cookie) {
    return res.status(400).json({ error: 'Missing target or cookie' });
  }

  try {
    // Clean cookie
    const cleanCookie = cookie.trim().startsWith('.ROBLOSECURITY=')
      ? cookie.trim()
      : `.ROBLOSECURITY=${cookie.trim()}`;

    // 1. Resolve username → userId if needed
    let userId = target;

    if (!/^\d+$/.test(target)) {
      const userRes = await fetch(`https://users.roblox.com/v1/usernames/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cookie': cleanCookie,
          'User-Agent': 'Mozilla/5.0 (compatible; BlockChecker/1.0)'
        },
        body: JSON.stringify({
          usernames: [target],
          excludeBannedUsers: false
        })
      });

      const userData = await userRes.json();

      if (!userData.data || userData.data.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      userId = userData.data[0].id;
    }

    // 2. Fetch the profile page with the cookie
    const profileRes = await fetch(`https://www.roblox.com/users/${userId}/profile`, {
      headers: {
        'Cookie': cleanCookie,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      redirect: 'follow'
    });

    if (!profileRes.ok) {
      return res.status(profileRes.status).json({
        error: `Profile request failed (${profileRes.status})`
      });
    }

    const html = await profileRes.text();

    // 3. Heuristic detection
    // When blocked, Roblox hides most sections (games, inventory, friends, etc.)
    // and only shows limited info (bio, groups, join date).

    const hasFullInventory = html.includes('data-testid="inventory"') || 
                             html.includes('Inventory') && html.includes('item-card');
    const hasFriendsSection = html.includes('Friends') && html.includes('data-testid="friends"');
    const hasGamesSection = html.includes('Creations') || html.includes('Experiences');
    const hasLimitedViewMarkers = html.includes('This profile is private') ||
                                  (html.match(/group/gi) || []).length < 3;

    // Stronger signals of restricted view
    const inventoryVisible = /inventory/i.test(html) && !/hidden|restricted|private/i.test(html);
    const friendsVisible = /friends/i.test(html) && html.includes('avatar-card');

    let isRestricted = false;
    let reason = '';

    if (!friendsVisible && !inventoryVisible) {
      isRestricted = true;
      reason = 'Profile appears heavily restricted (friends + inventory sections missing or hidden). This is the common pattern when the target has blocked you.';
    } else if (!friendsVisible) {
      isRestricted = true;
      reason = 'Friends section is not visible. Possible block or privacy restriction.';
    } else {
      isRestricted = false;
      reason = 'Profile shows normal content (friends/inventory visible). Most likely not blocked.';
    }

    return res.status(200).json({
      status: isRestricted ? 'Likely Blocked / Restricted' : 'Not Blocked (Normal View)',
      isRestricted,
      userId,
      details: reason + `\n\nUser ID: ${userId}`
    });

  } catch (err) {
    console.error(err);
    return res.status(500).json({
      error: 'Internal error: ' + err.message
    });
  }
}
