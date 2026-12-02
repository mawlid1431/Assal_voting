// Usage: npm run test:voting
// Exercises the voting rules in data/voting_rules.sql as a public visitor
// (anon key), then removes every row it created.
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const anon = createClient(url, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } })
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
})

const tag = `zztest${Date.now()}`
const { data: originalSchedule } = await admin.from('voting_schedule').select('starts_at, ends_at').eq('id', true).single()

async function setSchedule(startOffsetMin, endOffsetMin) {
    const at = m => m === null ? null : new Date(Date.now() + m * 60_000).toISOString()
    const { error } = await admin.from('voting_schedule').update({ starts_at: at(startOffsetMin), ends_at: at(endOffsetMin) }).eq('id', true)
    if (error) throw error
}
const created = { candidates: [], emails: [] }
let failures = 0

function expect(label, actual, expected) {
    const pass = JSON.stringify(actual) === JSON.stringify(expected)
    if (!pass) failures++
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${pass ? '' : `\n      expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`)
}

async function vote(name, email, phone, votes) {
    created.emails.push(email.toLowerCase())
    const { data, error } = await anon.rpc('submit_vote', { p_full_name: name, p_email: email, p_phone: phone, p_votes: votes })
    if (error) throw error
    return data
}

async function check(name, email, phone) {
    created.emails.push(email.toLowerCase())
    const { data, error } = await anon.rpc('check_voter_eligibility', { p_full_name: name, p_email: email, p_phone: phone })
    if (error) throw error
    return data
}

async function addCandidate(name, slot, email, phone) {
    const { data, error } = await admin.from('voting_positions')
        .insert({ name, role: slot, position_slot: slot }).select().single()
    if (error) throw error
    created.candidates.push(data.id)
    if (email || phone) {
        const { error: contactError } = await admin.from('candidate_contacts')
            .insert({ candidate_id: data.id, email, phone_number: phone })
        if (contactError) throw contactError
    }
    return data
}

async function cleanup() {
    const { data: voters } = await admin.from('voters').select('id, email').like('email', `%${tag}%`)
    for (const v of voters || []) await admin.from('voters').delete().eq('id', v.id)
    await admin.from('voting_history').delete().like('email', `%${tag}%`)
    await admin.from('vote_attempts').delete().like('email', `%${tag}%`)
    if (created.candidates.length) await admin.from('voting_positions').delete().in('id', created.candidates)
}

try {
    await setSchedule(null, null)
    const closedCheck = await anon.rpc('check_voter_eligibility', { p_full_name: `Not Yet ${tag}`, p_email: `notyet.${tag}@mail.com`, p_phone: '+252 63 1000023' })
    created.emails.push(`notyet.${tag}@mail.com`)
    expect('voting is refused until an admin opens it', closedCheck.data?.code, 'VOTING_NOT_OPEN')

    await setSchedule(-1, null)
    const pres = await addCandidate(`Pres ${tag}`, 'president')
    const vp = await addCandidate(`Molwid ${tag}`, 'vice_president', `molwid.${tag}@mail.com`, '+252 63 9000001')
    const vp2 = await addCandidate(`Rival ${tag}`, 'vice_president')

    let r = await vote(`Voter One ${tag}`, `one.${tag}@mail.com`, '+252 63 1000001', { president: pres.id, vice_president: vp.id })
    expect('valid vote is accepted', r.ok, true)

    r = await vote(`Voter One ${tag}`, `one.${tag}@mail.com`, '+252 63 1000001', { president: pres.id })
    expect('same person voting twice is rejected', [r.code, r.fields], ['ALREADY_VOTED', ['email', 'phone_number', 'full_name']])

    r = await vote(`Someone Else ${tag}`, `  ONE.${tag}@Mail.com `, '+252 63 1000099', { president: pres.id })
    expect('same email (different case/spaces) is rejected', [r.code, r.fields], ['ALREADY_VOTED', ['email']])

    r = await vote(`Another Person ${tag}`, `two.${tag}@mail.com`, '063-1000001', { president: pres.id })
    expect('same phone in a different format is rejected', [r.code, r.fields], ['ALREADY_VOTED', ['phone_number']])

    r = await vote(`voter   ONE ${tag}`, `three.${tag}@mail.com`, '+252 63 1000003', { president: pres.id })
    expect('same name (different case/spacing) is rejected', [r.code, r.fields], ['ALREADY_VOTED', ['full_name']])

    r = await check(`Molwid ${tag}`, `other.${tag}@mail.com`, '+252 63 1000004')
    expect('candidate recognised by name: own position blocked', [r.ok, r.blocked_positions], [true, ['vice_president']])

    r = await check(`Different Name ${tag}`, `MOLWID.${tag}@mail.com`, '+252 63 1000005')
    expect('candidate recognised by email: own position blocked', [r.ok, r.blocked_positions], [true, ['vice_president']])

    r = await vote(`Different Name ${tag}`, `molwid.${tag}@mail.com`, '+252 63 1000005', { vice_president: vp.id })
    expect('candidate cannot vote for himself', [r.code, r.position], ['CANDIDATE_OWN_POSITION', 'vice_president'])

    r = await vote(`Different Name ${tag}`, `molwid.${tag}@mail.com`, '+252 63 1000005', { vice_president: vp2.id })
    expect('candidate cannot vote for a rival in the same position', [r.code, r.position], ['CANDIDATE_OWN_POSITION', 'vice_president'])

    r = await vote(`Molwid ${tag}`, `molwid.${tag}@mail.com`, '0639000001', { president: pres.id })
    expect('candidate can still vote for other positions', r.ok, true)

    r = await vote(`Wrong Slot ${tag}`, `four.${tag}@mail.com`, '+252 63 1000006', { president: vp.id })
    expect('candidate picked under the wrong position is rejected', r.code, 'INVALID_VOTE')

    r = await vote(`No Votes ${tag}`, `five.${tag}@mail.com`, '+252 63 1000007', {})
    expect('empty ballot is rejected', r.code, 'NO_VOTES')

    r = await vote(`Bad Email ${tag}`, `not-an-email-${tag}`, '+252 63 1000008', { president: pres.id })
    expect('invalid email is rejected', r.code, 'INVALID_EMAIL')

    r = await vote(`Bad Phone ${tag}`, `six.${tag}@mail.com`, '12ab', { president: pres.id })
    expect('invalid phone is rejected', r.code, 'INVALID_PHONE')

    r = await vote(`Ali${tag}`, `seven.${tag}@mail.com`, '+252 63 1000010', { president: pres.id })
    expect('single-word name is rejected', r.code, 'INVALID_NAME')

    r = await vote(`QA x${tag.replace(/[a-z]/g, '')}`, `eight.${tag}@mail.com`, '+252 63 1000011', { president: pres.id })
    expect('name part with fewer than 2 letters is rejected', r.code, 'INVALID_NAME')

    r = await vote(`Other Slot ${tag}`, `nine.${tag}@mail.com`, '+252 63 1000012', { treasurer: pres.id })
    expect('positions other than President/Vice President are rejected', r.ok, false)

    const badSlot = await admin.from('voting_positions').insert({ name: `Treasurer ${tag}`, role: 'treasurer', position_slot: 'treasurer' }).select().single()
    if (badSlot.data) created.candidates.push(badSlot.data.id)
    expect('admin cannot create a position other than President/Vice President', Boolean(badSlot.error), true)

    const burst = await Promise.all(Array.from({ length: 5 }, () =>
        vote(`Double Click ${tag}`, `ten.${tag}@mail.com`, '+252 63 1000013', { president: pres.id, vice_president: vp2.id })))
    expect('5 simultaneous submits of the same vote: exactly one is accepted', burst.filter(x => x.ok).length, 1)

    const { count: dcCount } = await admin.from('voters').select('id', { count: 'exact', head: true }).eq('email', `ten.${tag}@mail.com`)
    expect('simultaneous submits create only one voter record', dcCount, 1)

    const direct = await anon.from('voters').insert({ full_name: `Direct ${tag}`, email: `direct.${tag}@mail.com`, phone_number: '+252 63 1000009' })
    expect('public cannot insert voters directly (bypassing rules)', Boolean(direct.error), true)

    const peek = await anon.from('voters').select('email').limit(1)
    expect('public cannot read voters\' emails/phones', (peek.data || []).length === 0, true)

    await setSchedule(30, 90)
    r = await vote(`Too Early ${tag}`, `early.${tag}@mail.com`, '+252 63 1000020', { president: pres.id })
    expect('voting before the start time is rejected', r.code, 'VOTING_NOT_OPEN')

    await setSchedule(-90, -30)
    r = await vote(`Too Late ${tag}`, `late.${tag}@mail.com`, '+252 63 1000021', { president: pres.id })
    expect('voting after the end time is rejected', r.code, 'VOTING_CLOSED')

    await setSchedule(-5, 30)
    r = await vote(`In Time ${tag}`, `intime.${tag}@mail.com`, '+252 63 1000022', { president: pres.id })
    expect('voting inside the time window is accepted', r.ok, true)

    const { data: sched } = await anon.rpc('get_voting_schedule')
    expect('public can read the schedule and server time', Boolean(sched?.starts_at && sched?.server_now), true)

    const tamper = await anon.from('voting_schedule').update({ ends_at: null }).eq('id', true).select()
    expect('public cannot change the voting time', Boolean(tamper.error) || (tamper.data || []).length === 0, true)

    const contactsPeek = await anon.from('candidate_contacts').select('*').limit(1)
    expect('public cannot read candidate contact details', (contactsPeek.data || []).length === 0, true)
} catch (error) {
    failures++
    console.error('ERROR', error.message || error)
} finally {
    await admin.from('voting_schedule').update({ starts_at: originalSchedule?.starts_at ?? null, ends_at: originalSchedule?.ends_at ?? null }).eq('id', true)
    await cleanup()
}

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll voting rules work.')
process.exit(failures ? 1 : 0)
