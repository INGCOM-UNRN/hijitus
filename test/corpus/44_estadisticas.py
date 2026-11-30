def media(xs):
    return sum(xs) / len(xs)


def varianza(xs):
    m = media(xs)
    total = 0
    for x in xs:
        total += (x - m) ** 2
    return total / len(xs)


datos = [2, 4, 4, 4, 5, 5, 7, 9]
print(media(datos), varianza(datos))
