import sys, yaml
variant = sys.argv[1]
m = yaml.safe_load(open('manifest.yml'))
a = m['modules']['rovo:agent'][0]
GENERIC = 'You help users answer questions about their Jira work items by calling the actions provided. Keep answers short.'
NEUTRAL = open('scripts/prompt-neutral.txt').read() if variant in ('neutral',) else None
if variant == 'generic_prompt':
    a['prompt'] = GENERIC
elif variant == 'generic_meta':
    a['description'] = 'Checks planned engagement requests against company policy.'
    a['conversationStarters'] = ['Check this request', 'Show the yearly summary']
    a['name'] = 'Daylight'
elif variant == 'all_generic':
    a['prompt'] = GENERIC
    a['description'] = 'Checks planned engagement requests against company policy.'
    a['conversationStarters'] = ['Check this request', 'Show the yearly summary']
    a['name'] = 'Daylight'
    a.pop('followUpPrompt', None)
elif variant == 'no_egress':
    m['permissions'].pop('external', None)
elif variant == 'neutral':
    a['prompt'] = NEUTRAL
    a['name'] = 'Daylight'
    a['description'] = 'Checks planned HCP engagement requests against Open Payments reporting rules, state rules and your company policy before anything is booked.'
    a['conversationStarters'] = ['Check this request', 'What does Vermont require?', 'Who is close to the reporting threshold?', 'What will we report to CMS this year?']
yaml.safe_dump(m, open('manifest.yml', 'w'), sort_keys=False, width=1000)
print('variant', variant, 'written')
