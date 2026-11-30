def es_palindromo(s):
    s = s.lower()
    i = 0
    j = len(s) - 1
    while i < j:
        if s[i] != s[j]:
            return False
        i += 1
        j -= 1
    return True


print(es_palindromo("Neuquen"), es_palindromo("hola"))
