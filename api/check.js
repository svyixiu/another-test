export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { target, cookie } = req.body || {};

  if (!target || !cookie) {
    return res.status(400).json({ error: 'Missing target or cookie' });
  }

  try {
    const cleanCookie = cookie.trim().startsWith('.ROBLOSECURITY=')
      ? cookie.trim()
      : `.ROBLOSECURITY=${cookie.trim()}`;

    const headers = {
      'Cookie': cleanCookie,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Referer': 'https://www.roblox.com/',
      'Origin': 'https://www.roblox.com'
    };

    // ---------- 1. Resolve username → userId ----------
    let userId = target;

    if (!/^\d+$/.test(target)) {
      const userRes = await fetch('https://users.roblox.com/v1/usernames/users', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          usernames: [target],
          excludeBannedUsers: false
        })
      });

      const userData = await userRes.json();

      if (!userData?.data?.[0]?.id) {
        return res.status(404).json({ error: 'User not found' });
      }

      userId = userData.data[0].id;
    }

    // ---------- 2. Fetch the profile page ----------
    const profileRes = await fetch(`https://www.roblox.com/users/${userId}/profile`, {
      headers,
      redirect: 'follow'
    });

    if (!profileRes.ok) {
      return res.status(profileRes.status).json({
        error: `Failed to load profile (HTTP ${profileRes.status})`
      });
    }

    const html = await profileRes.text();

    // ---------- 3. Strong detection signals ----------

    // These elements almost always exist on a normal full profile
    const hasFriendsSection = html.includes('data-testid="friends"') || 
                              html.includes('Friends') && html.includes('avatar-card');

    const hasInventorySection = html.includes('data-testid="inventory"') ||
                                (html.includes('Inventory') && html.includes('item-card'));

    const hasCreationsSection = html.includes('Creations') || html.includes('Experiences');

    const hasCollections = html.includes('Collections') || html.includes('Favorites');

    // Restricted profiles usually only show bio + groups + join date
    const limitedContentOnly = 
      !hasFriendsSection &&
      !hasInventorySection &&
      !hasCreationsSection;

    // Extra strong signal: many restricted profiles contain this kind of text or structure
    const looksRestricted = limitedContentOnly ||
      html.includes('This user\'s inventory is private') ||
      html.includes('This profile is private') ||
      (html.match(/group/gi) || []).length <= 2 && !hasFriendsSection;

    let isRestricted = false;
    let confidence = 'Low';
    let reason = '';

    if (limitedContentOnly) {
      isRestricted = true;
      confidence = 'High';
      reason = 'Profile is missing Friends, Inventory, and Creations sections. This is the typical pattern when the target has blocked you (or has very strict privacy).';
    } else if (!hasFriendsSection && !hasInventorySection) {
      isRestricted = true;
      confidence = 'Medium';
      reason = 'Friends and Inventory sections are not visible. Possible block or privacy restriction.';
    } else {
      isRestricted = false;
      confidence = 'High';
      reason = 'Profile shows normal full content (Friends / Inventory / Creations visible). Most likely not blocked.';
    }

    return res.status(200).json({
      status: isRestricted 
        ? `Likely Blocked / Restricted (${confidence} confidence)` 
        : `Not Blocked (${confidence} confidence)`,
      isRestricted,
      userId,
      details: reason + `\n\nUser ID: ${userId}`
    });

  } catch (err) {
    console.error(err);
    return res.status(500).json({
      error: 'Internal error: ' + (err.message || 'Unknown error')
    });
  }
}
