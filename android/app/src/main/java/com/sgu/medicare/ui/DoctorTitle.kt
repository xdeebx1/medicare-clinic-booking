package com.sgu.medicare.ui

/**
 * Adds the Arabic "د. " title unless the stored name already carries a title
 * (seed names such as "Dr. Karim Fouad" did, which showed "د. Dr. Karim").
 */
fun doctorTitle(name: String?): String {
    val n = name.orEmpty().trim()
    if (n.isEmpty()) return ""
    return if (n.startsWith("Dr", ignoreCase = true) || n.startsWith("د.") || n.startsWith("دكتور")) n else "د. $n"
}
