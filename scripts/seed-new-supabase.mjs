// Usage: npm run seed:supabase
// Creates the admin login accounts in the Supabase project from .env and
// verifies that data/setup_new_project.sql has been run.
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const adminAccounts = (process.env.ADMIN_ACCOUNTS || '')
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
    .map(entry => {
        const separator = entry.indexOf(':')
        return { email: entry.slice(0, separator), password: entry.slice(separator + 1) }
    })

if (!url || !serviceKey) {
    console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env')
    process.exit(1)
}

const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
})

async function seedAdmins() {
    const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 })
    if (error) throw error
    const existing = new Set(data.users.map(u => u.email?.toLowerCase()))

    for (const { email, password } of adminAccounts) {
        if (existing.has(email.toLowerCase())) {
            console.log(`  admin exists:  ${email}`)
            continue
        }
        const { error: createError } = await supabase.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
        })
        if (createError) throw createError
        console.log(`  admin created: ${email}`)
    }
}

async function verifySchema() {
    const tables = ['voting_positions', 'leadership', 'voters', 'candidate_rankings', 'voting_history', 'vote_attempts']
    let ok = true
    for (const table of tables) {
        const { count, error } = await supabase.from(table).select('*', { count: 'exact' }).limit(1)
        if (error || count === null) {
            ok = false
            console.log(`  MISSING  ${table}${error ? ` (${error.message || error.code})` : ''}`)
        } else {
            console.log(`  ok       ${table}: ${count} rows`)
        }
    }

    const { data: bucket } = await supabase.storage.getBucket('candidate-images')
    if (bucket) {
        console.log(`  ok       storage bucket candidate-images (public: ${bucket.public})`)
    } else {
        ok = false
        console.log('  MISSING  storage bucket candidate-images')
    }
    return ok
}

console.log(`Supabase project: ${url}\n`)
console.log('Admin accounts:')
await seedAdmins()
console.log('\nDatabase:')
const schemaOk = await verifySchema()

if (!schemaOk) {
    console.log('\nSchema is not set up yet. Open Supabase Dashboard -> SQL Editor,')
    console.log('paste data/setup_new_project.sql, click Run, then run this script again.')
    process.exit(1)
}
console.log('\nNew Supabase project is ready.')
