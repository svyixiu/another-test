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
      'Accept': 'application/json',
      'Referer': 'https://www.roblox.com/'
    };

    // 1. Resolve username → userId
    let userId = target;
    let username = target;

    if (!/^\d+$/.test(target)) {
      const userRes = await fetch('https://users.roblox.com/v1/usernames/users', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernames: [target], excludeBannedUsers: false })
      });

      const userData = await userRes.json();
      if (!userData?.data?.[0]?.id) {
        return res.status(404).json({ error: 'User not found' });
      }

      userId = userData.data[0].id;
      username = userData.data[0].name;
    } else {
      // Get username from ID
      const infoRes = await fetch(`https://users.roblox.com/v1/users/${userId}`, { headers });
      const info = await infoRes.json();
      username = info.name || userId;
    }

    // 2. Run several checks in parallel
    const [friendsStatusRes, friendsCountRes, inventoryRes, groupsRes] = await Promise.all([
      fetch(`https://friends.roblox.com/v1/users/2551603172/friends/statuses?userIds=${userId}`, { headers }),
      fetch(`https://friends.roblox.com/v1/users/${userId}/friends/count`, { headers }),
      fetch(`https://inventory.roblox.com/v1/users/${userId}/assets/collectibles?limit=10&sortOrder=Asc`, { headers }),
      fetch(`https://groups.roblox.com/v1/users/${userId}/groups/roles`, { headers })
    ]);

    const friendsStatus = await friendsStatusRes.json().catch(() => null);
    const friendsCount = await friendsCountRes.json().catch(() => null);
    const inventory = await inventoryRes.json().catch(() => null);
    const groups = await groupsRes.json().catch(() => null);

    // 3. Score visibility
    let visibleScore = 0;
    const details = [];

    // Friendship status
    const status = friendsStatus?.data?.[0]?.status || 'Unknown';
    details.push(`Friendship status: ${status}`);

    // Friends count
    if (friendsCountRes.ok && typeof friendsCount?.count === 'number') {
      visibleScore += 1;
      details.push(`Friends count: visible (${friendsCount.count})`);
    } else {
      details.push(`Friends count: restricted/failed`);
    }

    // Inventory
    if (inventoryRes.ok && Array.isArray(inventory?.data)) {
      visibleScore += 1;
      details.push(`Inventory/collectibles: visible (${inventory.data.length} items shown)`);
    } else {
      details.push(`Inventory/collectibles: restricted/failed`);
    }

    // Groups
    if (groupsRes.ok && Array.isArray(groups?.data)) {
      visibleScore += 1;
      details.push(`Groups: visible (${groups.data.length} groups)`);
    } else {
      details.push(`Groups: restricted/failed`);
    }

    // Final decision
    let isRestricted = false;
    let confidence = 'High';
    let statusText = '';

    if (visibleScore >= 2) {
      isRestricted = false;
      statusText = 'Not Blocked';
      confidence = 'High';
    } else if (visibleScore === 1) {
      isRestricted = true;
      statusText = 'Possibly Restricted';
      confidence = 'Medium';
    } else {
      isRestricted = true;
      statusText = 'Likely Blocked / Heavily Restricted';
      confidence = 'High';
    }

    return res.status(200).json({
      status: `${statusText} (${confidence} confidence)`,
      isRestricted,
      userId,
      username,
      details: details.join('\n') + `\n\nVisible score: ${visibleScore}/3`
    });

  } catch (err) {
    console.error(err);
    return res.status(500).json({
      error: 'Internal error: ' + (err.message || 'Unknown error')
    });
  }
}
